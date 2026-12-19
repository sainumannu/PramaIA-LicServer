"""License service containing business logic for license operations."""
import uuid
from datetime import datetime, date, timedelta
from typing import Optional, List, Tuple
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, update, and_
from sqlalchemy.orm import selectinload

from backend.models.cached_app import CachedApp
from backend.models.license import (
    License, LicenseHeartbeat, ActivationRequest,
    LicenseStatus, DeploymentType
)
from backend.schemas.license_schemas import (
    ActivationRequestCreate, ValidateRequest, HeartbeatRequest,
    RefreshLicenseRequest, DeactivateRequest, RevokeRequest,
    IssueLicenseRequest, LicenseResponse, ValidateResponse,
    DeploymentTypeEnum, LicenseStatusEnum, CustomerInfo, Entitlements,
    EnvironmentInfo, ValidityInfo, AppEntitlement, GlobalLimits,
    ImportActivationRequestFile
)


def generate_license_id() -> str:
    """Generate a unique license ID in format LIC-PA-YYYY-XXXX."""
    year = datetime.now().year
    random_part = uuid.uuid4().hex[:4].upper()
    return f"LIC-PA-{year}-{random_part}"


def generate_request_id() -> str:
    """Generate a unique activation request ID."""
    return f"REQ-{uuid.uuid4().hex[:8].upper()}"


ALL_MODULES = "*"


def distribute_modules(modules: List[str], catalogs: dict[str, set]) -> Tuple[dict, List[str]]:
    """Divide i moduli di una licenza non multi-app tra le app nel cui catalogo esistono.

    Un codice presente in più app va a ciascuna. Ritorna ({app_id: [codici]}, codici che non
    esistono in nessuna app); le app senza moduli scelti non compaiono.
    """
    by_app = {
        app_id: sorted(set(modules) & codes)
        for app_id, codes in sorted(catalogs.items())
    }
    known = set().union(*catalogs.values()) if catalogs else set()
    unknown = sorted(set(modules) - known)
    return {app_id: codes for app_id, codes in by_app.items() if codes}, unknown


def module_allowed(license: License, module: str, app_id: Optional[str] = None) -> bool:
    """True se la licenza abilita il modulo (per l'app indicata, se la licenza è divisa per app)."""
    flat = license.modules or []
    if ALL_MODULES in flat:
        return True
    if app_id:
        if license.apps_entitlements and app_id in license.apps_entitlements:
            app_modules = license.apps_entitlements[app_id].get("modules") or []
            return ALL_MODULES in app_modules or module in app_modules
        if license.modules_by_app:
            return module in license.modules_by_app.get(app_id, [])
    if license.apps_entitlements and not flat:
        return any(module in (ent.get("modules") or []) for ent in license.apps_entitlements.values())
    return module in flat


class LicenseService:
    """Service class for license operations."""
    
    def __init__(self, db: AsyncSession):
        self.db = db
    
    # ==================== Activation Request ====================
    
    async def create_activation_request(
        self,
        request: ActivationRequestCreate,
        tenant_id: Optional[str] = None
    ) -> ActivationRequest:
        """Create a new activation request."""
        activation = ActivationRequest(
            request_id=generate_request_id(),
            customer_name=request.customer_name,
            customer_vat_or_cf=request.customer_vat_or_cf,
            customer_email=request.customer_email,
            requested_modules=request.requested_modules,
            requested_max_users=request.requested_max_users,
            requested_max_instances=request.requested_max_instances,
            fingerprint=request.fingerprint,
            deployment_type=DeploymentType(request.deployment_type.value) if request.deployment_type else None,
            hostname=request.hostname,
            ip_address=request.ip_address,
            notes=request.notes,
            status="pending"
        )
        
        self.db.add(activation)
        await self.db.commit()
        await self.db.refresh(activation)
        return activation
    
    async def import_activation_requests(
        self,
        payload: ImportActivationRequestFile
    ) -> Tuple[str, List[ActivationRequest]]:
        """Crea una ActivationRequest per ogni app del file di richiesta del Portal
        (docs/LICENZE_MODULI_STANDARD.md §3), conservando il catalogo moduli dell'app:
        la scelta in fase di emissione si fa sempre su quel catalogo, non su un elenco fisso.
        """
        batch_id = f"IMP-{uuid.uuid4().hex[:10].upper()}"
        created: List[ActivationRequest] = []

        for app in payload.apps:
            notes = f"Importato da richiesta Portal (lotto {batch_id})."
            if app.error:
                notes += f" Catalogo moduli non disponibile: {app.error}"

            activation = ActivationRequest(
                request_id=generate_request_id(),
                customer_name=payload.customer.name,
                customer_vat_or_cf=payload.customer.vat_or_cf,
                requested_modules=app.requested.modules if app.requested else None,
                requested_max_users=app.requested.max_users if app.requested else None,
                fingerprint=app.fingerprint,
                deployment_type=DeploymentType(app.deployment_type.value) if app.deployment_type else DeploymentType.ON_PREM,
                status="pending",
                notes=notes,
                app_id=app.app_id,
                app_name=app.app_name,
                app_version=app.app_version,
                modules_catalog=[m.model_dump(exclude_none=True) for m in app.modules_catalog] if app.modules_catalog else None,
                umbrella_module=app.umbrella_module,
                source="import",
                import_batch_id=batch_id,
            )
            self.db.add(activation)
            created.append(activation)

        await self.db.commit()
        for activation in created:
            await self.db.refresh(activation)

        return batch_id, created

    async def get_activation_request(self, request_id: str) -> Optional[ActivationRequest]:
        """Get an activation request by ID."""
        result = await self.db.execute(
            select(ActivationRequest).where(ActivationRequest.request_id == request_id)
        )
        return result.scalar_one_or_none()
    
    async def list_activation_requests(
        self,
        status: Optional[str] = None,
        limit: int = 100,
        offset: int = 0
    ) -> Tuple[List[ActivationRequest], int]:
        """List activation requests with optional status filter."""
        query = select(ActivationRequest)
        count_query = select(ActivationRequest)
        
        if status:
            query = query.where(ActivationRequest.status == status)
            count_query = count_query.where(ActivationRequest.status == status)
        
        query = query.order_by(ActivationRequest.requested_at.desc()).offset(offset).limit(limit)
        
        result = await self.db.execute(query)
        requests = result.scalars().all()
        
        count_result = await self.db.execute(count_query)
        total = len(count_result.scalars().all())
        
        return list(requests), total
    
    # ==================== Issue License ====================
    
    async def issue_license(
        self,
        request: IssueLicenseRequest,
        issued_by: str,
        tenant_id: Optional[str] = None,
        replaces: Optional[License] = None,
    ) -> License:
        """Issue a new license, either from activation request or direct.

        Con `replaces` la nuova licenza sostituisce quella indicata, nello stesso commit:
        la vecchia passa a SUPERSEDED e le due restano collegate.
        """
        
        # If from activation request, get the request data
        activation = None
        if request.activation_request_id:
            activation = await self.get_activation_request(request.activation_request_id)
            if not activation:
                raise ValueError(f"Activation request {request.activation_request_id} not found")
            if activation.status != "pending":
                raise ValueError(f"Activation request {request.activation_request_id} is not pending")
        
        # Determine license details
        if activation:
            customer_name = request.customer.name if request.customer else activation.customer_name
            customer_vat = request.customer.vat_or_cf if request.customer else activation.customer_vat_or_cf
            modules = request.entitlements.modules if request.entitlements else (activation.requested_modules or [])
            max_users = request.entitlements.max_users if request.entitlements else (activation.requested_max_users or 1)
            max_instances = request.entitlements.max_instances if request.entitlements else (activation.requested_max_instances or 1)
            max_version = request.entitlements.max_version if request.entitlements else None
            max_concurrent_users = request.entitlements.max_concurrent_users if request.entitlements else None
            fingerprint = request.environment.fingerprint if request.environment else activation.fingerprint
            deployment = request.environment.deployment_type if request.environment else (
                DeploymentTypeEnum(activation.deployment_type.value) if activation.deployment_type else DeploymentTypeEnum.ON_PREM
            )
        else:
            if not request.customer or not request.validity:
                raise ValueError("Customer and validity info required for direct license issue")
            customer_name = request.customer.name
            customer_vat = request.customer.vat_or_cf
            modules = request.entitlements.modules if request.entitlements else []
            max_users = request.entitlements.max_users if request.entitlements else 1
            max_instances = request.entitlements.max_instances if request.entitlements else 1
            max_version = request.entitlements.max_version if request.entitlements else None
            max_concurrent_users = request.entitlements.max_concurrent_users if request.entitlements else None
            fingerprint = request.environment.fingerprint if request.environment else None
            deployment = request.environment.deployment_type if request.environment else DeploymentTypeEnum.ON_PREM
        
        # Get validity dates
        if request.validity:
            expires_at = request.validity.expires_at
            maintenance_until = request.validity.maintenance_until
        else:
            # Default: 1 year validity
            expires_at = date.today() + timedelta(days=365)
            maintenance_until = expires_at
        
        # Create the license
        license_id = request.license_id or generate_license_id()
        
        # Handle extended entitlements
        apps_entitlements_dict = None
        global_limits_dict = None
        if request.apps_entitlements:
            apps_entitlements_dict = {
                app_id: ent.model_dump() for app_id, ent in request.apps_entitlements.items()
            }
        if request.global_limits:
            global_limits_dict = request.global_limits.model_dump()

        modules_by_app = None
        if not apps_entitlements_dict and modules and ALL_MODULES not in modules:
            modules_by_app, unknown = distribute_modules(modules, await self._module_catalogs(activation))
            if unknown:
                raise ValueError(
                    "Moduli che non esistono in nessuna app: " + ", ".join(unknown)
                    + ". Aggiorna l'elenco delle app dal Portal o toglili dalla licenza."
                )

        license = License(
            license_id=license_id,
            customer_name=customer_name,
            customer_vat_or_cf=customer_vat,
            modules=modules,
            max_users=max_users,
            max_instances=max_instances,
            max_version=max_version,
            max_concurrent_users=max_concurrent_users,
            fingerprint=fingerprint,
            deployment_type=DeploymentType(deployment.value),
            issued_at=date.today(),
            expires_at=expires_at,
            maintenance_until=maintenance_until,
            status=LicenseStatus.ACTIVE,
            tenant_id=tenant_id,
            created_by=issued_by,
            apps_entitlements=apps_entitlements_dict,
            global_limits=global_limits_dict,
            modules_by_app=modules_by_app,
        )
        
        self.db.add(license)

        if replaces is not None:
            now = datetime.utcnow()
            license.replaces_license_id = replaces.license_id
            replaces.status = LicenseStatus.SUPERSEDED
            replaces.replaced_by_license_id = license_id
            replaces.updated_at = now
        
        # Update activation request if applicable
        if activation:
            activation.status = "approved"
            activation.processed_at = datetime.utcnow()
            activation.processed_by = issued_by
            activation.issued_license_id = license_id
        
        await self.db.commit()
        await self.db.refresh(license)
        return license
    
    async def _module_catalogs(self, activation: Optional[ActivationRequest]) -> dict[str, set]:
        """Codici modulo di ogni app: dalla copia locale delle app del Portal, più il catalogo
        che l'app ha dichiarato nella richiesta di attivazione, se la licenza nasce da una.

        Ogni app ha anche il suo modulo generico (il codice uguale all'app_id, o l'umbrella_module
        della richiesta), che abilita i moduli di base per le licenze emesse prima dei moduli.
        """
        result = await self.db.execute(select(CachedApp).where(CachedApp.is_active == True))  # noqa: E712
        catalogs = {app.app_id: set(app.modules or []) | {app.app_id} for app in result.scalars().all()}
        if activation and activation.app_id:
            declared = {
                e.get("code") for e in (activation.modules_catalog or [])
                if isinstance(e, dict) and e.get("code")
            }
            declared |= {activation.app_id} | ({activation.umbrella_module} if activation.umbrella_module else set())
            catalogs[activation.app_id] = catalogs.get(activation.app_id, set()) | declared
        return catalogs

    # ==================== Get License ====================
    
    async def get_license(self, license_id: str) -> Optional[License]:
        """Get a license by ID."""
        result = await self.db.execute(
            select(License).where(License.license_id == license_id)
        )
        return result.scalar_one_or_none()
    
    async def delete_license(self, license_id: str) -> bool:
        """Delete a license permanently."""
        license = await self.get_license(license_id)
        if not license:
            return False
        
        await self.db.delete(license)
        await self.db.commit()
        return True
    
    async def list_licenses(
        self,
        tenant_id: Optional[str] = None,
        status: Optional[LicenseStatus] = None,
        limit: int = 100,
        offset: int = 0
    ) -> Tuple[List[License], int]:
        """List licenses with optional filters."""
        query = select(License)
        count_query = select(License)
        
        conditions = []
        if tenant_id:
            conditions.append(License.tenant_id == tenant_id)
        if status:
            conditions.append(License.status == status)
        
        if conditions:
            query = query.where(and_(*conditions))
            count_query = count_query.where(and_(*conditions))
        
        query = query.order_by(License.created_at.desc()).offset(offset).limit(limit)
        
        result = await self.db.execute(query)
        licenses = result.scalars().all()
        
        count_result = await self.db.execute(count_query)
        total = len(count_result.scalars().all())
        
        return list(licenses), total
    
    # ==================== Validate License ====================
    
    async def validate_license(self, request: ValidateRequest) -> ValidateResponse:
        """Validate a license and return detailed status."""
        license = await self.get_license(request.license_id)
        
        if not license:
            return ValidateResponse(
                valid=False,
                license_id=request.license_id,
                status=LicenseStatusEnum.PENDING,  # Unknown
                message="License not found"
            )
        
        # Check status
        if license.status == LicenseStatus.REVOKED:
            return ValidateResponse(
                valid=False,
                license_id=license.license_id,
                status=LicenseStatusEnum.REVOKED,
                message="License has been revoked"
            )
        
        if license.status == LicenseStatus.DEACTIVATED:
            return ValidateResponse(
                valid=False,
                license_id=license.license_id,
                status=LicenseStatusEnum.DEACTIVATED,
                message="License has been deactivated"
            )
        
        if license.status == LicenseStatus.SUPERSEDED:
            return ValidateResponse(
                valid=False,
                license_id=license.license_id,
                status=LicenseStatusEnum.SUPERSEDED,
                message=f"License has been replaced by {license.replaced_by_license_id}"
            )

        if license.status == LicenseStatus.SUSPENDED:
            return ValidateResponse(
                valid=False,
                license_id=license.license_id,
                status=LicenseStatusEnum.SUSPENDED,
                message="License is suspended"
            )
        
        # Check expiration
        today = date.today()
        if license.expires_at < today:
            return ValidateResponse(
                valid=False,
                license_id=license.license_id,
                status=LicenseStatusEnum.EXPIRED,
                message="License has expired",
                expires_at=license.expires_at
            )
        
        # Check fingerprint - if license has fingerprint, request MUST provide matching one
        if license.fingerprint:
            if not request.fingerprint:
                return ValidateResponse(
                    valid=False,
                    license_id=license.license_id,
                    status=LicenseStatusEnum(license.status.value),
                    message="Fingerprint required - this license is bound to a specific environment",
                    details={"fingerprint_required": True}
                )
            if request.fingerprint != license.fingerprint:
                return ValidateResponse(
                    valid=False,
                    license_id=license.license_id,
                    status=LicenseStatusEnum(license.status.value),
                    message="Fingerprint mismatch - license not valid for this environment",
                    details={"fingerprint_required": True, "provided_fingerprint": request.fingerprint[:8] + "..."}
                )
        
        # Check module access if specified
        if request.module:
            if not module_allowed(license, request.module, request.app_id):
                where = f" for app '{request.app_id}'" if request.app_id else ""
                return ValidateResponse(
                    valid=False,
                    license_id=license.license_id,
                    status=LicenseStatusEnum(license.status.value),
                    message=f"Module '{request.module}' not included in license{where}",
                    modules=license.modules
                )
        
        # Check user count if specified
        if request.check_users and license.effective_max_users:
            if request.check_users > license.effective_max_users:
                return ValidateResponse(
                    valid=False,
                    license_id=license.license_id,
                    status=LicenseStatusEnum(license.status.value),
                    message=f"User count ({request.check_users}) exceeds license limit ({license.effective_max_users})",
                    max_users=license.effective_max_users
                )
        
        # Check instance count if specified
        if request.check_instances and license.max_instances:
            if request.check_instances > license.max_instances:
                return ValidateResponse(
                    valid=False,
                    license_id=license.license_id,
                    status=LicenseStatusEnum(license.status.value),
                    message=f"Instance count ({request.check_instances}) exceeds license limit ({license.max_instances})",
                    max_instances=license.max_instances
                )
        
        # Multi-app validation
        app_entitlement_response = None
        global_limits_response = None
        
        if request.app_id and license.apps_entitlements:
            app_ent = license.apps_entitlements.get(request.app_id)
            if not app_ent:
                return ValidateResponse(
                    valid=False,
                    license_id=license.license_id,
                    status=LicenseStatusEnum(license.status.value),
                    message=f"App '{request.app_id}' not included in license",
                    details={"available_apps": list(license.apps_entitlements.keys())}
                )
            
            if not app_ent.get("enabled", True):
                return ValidateResponse(
                    valid=False,
                    license_id=license.license_id,
                    status=LicenseStatusEnum(license.status.value),
                    message=f"App '{request.app_id}' is disabled in this license"
                )
            
            # Check per-role user limits
            if request.user_counts_by_role and "users" in app_ent:
                users_config = app_ent["users"]
                for role, count in request.user_counts_by_role.items():
                    limit = users_config.get(role, 0)
                    if limit != -1 and count > limit:  # -1 = unlimited
                        return ValidateResponse(
                            valid=False,
                            license_id=license.license_id,
                            status=LicenseStatusEnum(license.status.value),
                            message=f"User count for role '{role}' ({count}) exceeds limit ({limit}) for app '{request.app_id}'",
                            details={"role": role, "count": count, "limit": limit}
                        )
            
            app_entitlement_response = AppEntitlement(**app_ent)
        
        if license.global_limits:
            global_limits_response = GlobalLimits(**license.global_limits)
            
            # Check total users across all roles if user_counts_by_role provided
            if request.user_counts_by_role:
                total_users = sum(request.user_counts_by_role.values())
                max_total = global_limits_response.max_total_users
                if max_total is not None and total_users > max_total:
                    return ValidateResponse(
                        valid=False,
                        license_id=license.license_id,
                        status=LicenseStatusEnum(license.status.value),
                        message=f"Total user count ({total_users}) exceeds global limit ({max_total})",
                        global_limits=global_limits_response
                    )
        
        # License is valid
        days_remaining = (license.expires_at - today).days
        
        return ValidateResponse(
            valid=True,
            license_id=license.license_id,
            status=LicenseStatusEnum.ACTIVE,
            message="License is valid",
            expires_at=license.expires_at,
            days_remaining=days_remaining,
            modules=license.modules,
            max_users=license.effective_max_users,
            max_instances=license.max_instances,
            app_entitlement=app_entitlement_response,
            global_limits=global_limits_response,
            details={
                "maintenance_until": license.maintenance_until.isoformat() if license.maintenance_until else None,
                "deployment_type": license.deployment_type.value if license.deployment_type else None
            }
        )
    
    # ==================== Heartbeat ====================
    
    async def process_heartbeat(self, request: HeartbeatRequest) -> Tuple[bool, str, bool]:
        """Process a license heartbeat. Returns (success, message, license_valid)."""
        license = await self.get_license(request.license_id)
        
        if not license:
            # Still record the heartbeat attempt
            heartbeat = LicenseHeartbeat(
                license_id=request.license_id,
                fingerprint=request.fingerprint,
                ip_address=request.ip_address,
                hostname=request.hostname,
                active_users=request.active_users,
                active_instances=request.active_instances,
                validation_result=False,
                validation_message="License not found"
            )
            self.db.add(heartbeat)
            await self.db.commit()
            return True, "Heartbeat recorded (license not found)", False
        
        # Validate the license
        validation = await self.validate_license(ValidateRequest(
            license_id=request.license_id,
            fingerprint=request.fingerprint,
            check_users=request.active_users,
            check_instances=request.active_instances
        ))
        
        # Record the heartbeat
        heartbeat = LicenseHeartbeat(
            license_id=request.license_id,
            fingerprint=request.fingerprint,
            ip_address=request.ip_address,
            hostname=request.hostname,
            active_users=request.active_users,
            active_instances=request.active_instances,
            validation_result=validation.valid,
            validation_message=validation.message
        )
        self.db.add(heartbeat)
        await self.db.commit()
        
        return True, validation.message, validation.valid
    
    async def get_heartbeat_history(
        self,
        license_id: str,
        limit: int = 100
    ) -> List[LicenseHeartbeat]:
        """Get heartbeat history for a license."""
        result = await self.db.execute(
            select(LicenseHeartbeat)
            .where(LicenseHeartbeat.license_id == license_id)
            .order_by(LicenseHeartbeat.timestamp.desc())
            .limit(limit)
        )
        return list(result.scalars().all())
    
    # ==================== Refresh License ====================
    
    async def refresh_license(
        self,
        request: RefreshLicenseRequest,
        refreshed_by: str
    ) -> License:
        """Refresh/renew a license."""
        license = await self.get_license(request.license_id)
        
        if not license:
            raise ValueError(f"License {request.license_id} not found")
        
        if license.status == LicenseStatus.REVOKED:
            raise ValueError("Cannot refresh a revoked license")
        
        # Calculate new dates
        if request.new_expires_at:
            license.expires_at = request.new_expires_at
        elif request.extend_days:
            # Extend from current expiry or today, whichever is later
            base_date = max(license.expires_at, date.today())
            license.expires_at = base_date + timedelta(days=request.extend_days)
        
        if request.new_maintenance_until:
            license.maintenance_until = request.new_maintenance_until
        elif request.extend_days and license.maintenance_until:
            base_date = max(license.maintenance_until, date.today())
            license.maintenance_until = base_date + timedelta(days=request.extend_days)
        
        # Reactivate if expired
        if license.status == LicenseStatus.EXPIRED:
            license.status = LicenseStatus.ACTIVE
        
        license.updated_at = datetime.utcnow()
        
        await self.db.commit()
        await self.db.refresh(license)
        return license
    
    # ==================== Deactivate License ====================
    
    async def deactivate_license(
        self,
        request: DeactivateRequest,
        deactivated_by: str
    ) -> License:
        """Deactivate a license (customer-initiated)."""
        license = await self.get_license(request.license_id)
        
        if not license:
            raise ValueError(f"License {request.license_id} not found")
        
        if license.status == LicenseStatus.REVOKED:
            raise ValueError("License is already revoked")
        
        if license.status == LicenseStatus.DEACTIVATED:
            raise ValueError("License is already deactivated")
        
        license.status = LicenseStatus.DEACTIVATED
        license.deactivated_at = datetime.utcnow()
        license.deactivated_by = deactivated_by
        license.updated_at = datetime.utcnow()
        
        await self.db.commit()
        await self.db.refresh(license)
        return license
    
    # ==================== Replace License ====================

    # Stati da cui si può aggiornare una licenza: quelle revocate, disattivate o già
    # sostituite non si aggiornano (si emette una licenza nuova da zero).
    REPLACEABLE_STATUSES = (LicenseStatus.ACTIVE, LicenseStatus.EXPIRED, LicenseStatus.SUSPENDED)

    async def replace_license(
        self,
        old_license_id: str,
        request: IssueLicenseRequest,
        issued_by: str,
    ) -> License:
        """Emette una nuova licenza (nuovo ID) che sostituisce quella indicata."""
        old = await self.get_license(old_license_id)
        if not old:
            raise LookupError(f"License {old_license_id} not found")
        if old.status not in self.REPLACEABLE_STATUSES:
            raise ValueError(f"La licenza {old_license_id} è {old.status.value}: non si può aggiornare")
        if request.activation_request_id or request.license_id:
            raise ValueError("L'aggiornamento genera sempre un nuovo ID e non usa richieste di attivazione")
        return await self.issue_license(request, issued_by=issued_by, tenant_id=old.tenant_id, replaces=old)

    # ==================== Revoke License ====================
    
    async def revoke_license(
        self,
        request: RevokeRequest,
        revoked_by: str
    ) -> License:
        """Revoke a license (admin action)."""
        license = await self.get_license(request.license_id)
        
        if not license:
            raise ValueError(f"License {request.license_id} not found")
        
        if license.status == LicenseStatus.REVOKED:
            raise ValueError("License is already revoked")
        if license.status == LicenseStatus.SUPERSEDED:
            raise ValueError(f"License has been replaced by {license.replaced_by_license_id}: revoke that one instead")
        
        license.status = LicenseStatus.REVOKED
        license.revoked_at = datetime.utcnow()
        license.revoked_by = revoked_by
        license.revocation_reason = request.reason
        license.updated_at = datetime.utcnow()
        
        await self.db.commit()
        await self.db.refresh(license)
        return license
    
    # ==================== Helper: Convert to Response ====================
    
    def license_to_response(self, license: License) -> LicenseResponse:
        """Convert a License model to LicenseResponse schema."""
        # Convert apps_entitlements from dict to Pydantic models
        apps_entitlements_response = None
        if license.apps_entitlements:
            apps_entitlements_response = {
                app_id: AppEntitlement(**ent) 
                for app_id, ent in license.apps_entitlements.items()
            }
        
        global_limits_response = None
        if license.global_limits:
            global_limits_response = GlobalLimits(**license.global_limits)
        
        return LicenseResponse(
            license_id=license.license_id,
            customer=CustomerInfo(
                name=license.customer_name,
                vat_or_cf=license.customer_vat_or_cf
            ),
            entitlements=Entitlements(
                modules=license.modules or [],
                max_users=license.effective_max_users,
                max_instances=license.max_instances,
                max_version=license.max_version,
                max_concurrent_users=license.max_concurrent_users,
            ),
            environment=EnvironmentInfo(
                fingerprint=license.fingerprint,
                deployment_type=DeploymentTypeEnum(license.deployment_type.value) if license.deployment_type else DeploymentTypeEnum.ON_PREM
            ),
            validity=ValidityInfo(
                issued_at=license.issued_at,
                expires_at=license.expires_at,
                maintenance_until=license.maintenance_until
            ),
            status=LicenseStatusEnum(license.status.value) if license.status else LicenseStatusEnum.PENDING,
            tenant_id=license.tenant_id,
            apps_entitlements=apps_entitlements_response,
            global_limits=global_limits_response,
            modules_by_app=license.modules_by_app,
            revoked_at=license.revoked_at,
            revoked_by=license.revoked_by,
            revocation_reason=license.revocation_reason,
            replaces_license_id=license.replaces_license_id,
            replaced_by_license_id=license.replaced_by_license_id,
        )
