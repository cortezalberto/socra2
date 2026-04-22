"""Service de Tarea Práctica (TP).

Las versiones publicadas son inmutables: PATCH sobre una tarea con
`estado != 'draft'` retorna 409. Las transiciones de estado
(draft → published → archived) viven en `publish`/`archive`. Para
"editar" una tarea publicada/archivada se debe crear una nueva versión
vía `new_version`, que produce una nueva fila en draft con
`version=parent.version+1` y `parent_tarea_id=parent.id`. El soft
delete deberá validar que no haya episodios CTR activos referenciando
la tarea — TODO cuando exista el mecanismo cross-service.
"""
from __future__ import annotations

from uuid import UUID, uuid4

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from academic_service.auth.dependencies import User
from academic_service.models import AuditLog, TareaPractica
from academic_service.repositories import (
    ComisionRepository,
    TareaPracticaRepository,
)
from academic_service.schemas.tarea_practica import (
    TareaPracticaCreate,
    TareaPracticaUpdate,
)


class TareaPracticaService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repo = TareaPracticaRepository(session)
        self.comisiones = ComisionRepository(session)

    async def create(
        self, data: TareaPracticaCreate, user: User
    ) -> TareaPractica:
        # Validar que la comisión existe (RLS la filtra por tenant)
        comision = await self.comisiones.get_or_404(data.comision_id)

        new_id = uuid4()
        tarea = await self.repo.create({
            "id": new_id,
            "tenant_id": user.tenant_id,
            "comision_id": comision.id,
            "codigo": data.codigo,
            "titulo": data.titulo,
            "enunciado": data.enunciado,
            "inicial_codigo": data.inicial_codigo,
            "fecha_inicio": data.fecha_inicio,
            "fecha_fin": data.fecha_fin,
            "peso": data.peso,
            "rubrica": data.rubrica,
            "estado": "draft",
            "version": 1,
            "parent_tarea_id": None,
            "created_by": user.id,
        })

        audit = AuditLog(
            tenant_id=user.tenant_id,
            user_id=user.id,
            action="tarea_practica.create",
            resource_type="tarea_practica",
            resource_id=new_id,
            changes={"after": data.model_dump(mode="json")},
        )
        self.session.add(audit)
        await self.session.flush()
        return tarea

    async def update(
        self, id_: UUID, data: TareaPracticaUpdate, user: User
    ) -> TareaPractica:
        obj = await self.repo.get_or_404(id_)
        if obj.estado != "draft":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Tarea en estado '{obj.estado}' es inmutable; cree una nueva versión",
            )

        changes = data.model_dump(exclude_unset=True, exclude_none=True)
        for k, v in changes.items():
            setattr(obj, k, v)

        audit = AuditLog(
            tenant_id=obj.tenant_id,
            user_id=user.id,
            action="tarea_practica.update",
            resource_type="tarea_practica",
            resource_id=id_,
            changes={"after": changes},
        )
        self.session.add(audit)
        await self.session.flush()
        await self.session.refresh(obj)
        return obj

    async def soft_delete(self, id_: UUID, user: User) -> TareaPractica:
        # TODO: validar que no haya episodios CTR activos referenciando
        # esta tarea_practica_id (cross-service check vía bus o HTTP a
        # ctr-service) — bloqueante una vez exista el mecanismo.
        obj = await self.repo.soft_delete(id_)
        audit = AuditLog(
            tenant_id=obj.tenant_id,
            user_id=user.id,
            action="tarea_practica.delete",
            resource_type="tarea_practica",
            resource_id=id_,
            changes={"soft_delete": True},
        )
        self.session.add(audit)
        await self.session.flush()
        return obj

    async def publish(self, tarea_id: UUID, user: User) -> TareaPractica:
        obj = await self.repo.get_or_404(tarea_id)
        if obj.estado == "published":
            return obj
        if obj.estado != "draft":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    f"No se puede publicar una tarea en estado '{obj.estado}'; "
                    "cree una nueva versión"
                ),
            )

        obj.estado = "published"

        audit = AuditLog(
            tenant_id=obj.tenant_id,
            user_id=user.id,
            action="tarea_practica.publish",
            resource_type="tarea_practica",
            resource_id=tarea_id,
            changes={"estado": {"before": "draft", "after": "published"}},
        )
        self.session.add(audit)
        await self.session.flush()
        await self.session.refresh(obj)
        return obj

    async def archive(self, tarea_id: UUID, user: User) -> TareaPractica:
        obj = await self.repo.get_or_404(tarea_id)
        if obj.estado != "published":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    f"No se puede archivar una tarea en estado '{obj.estado}'; "
                    "sólo se archivan tareas publicadas"
                ),
            )

        obj.estado = "archived"

        audit = AuditLog(
            tenant_id=obj.tenant_id,
            user_id=user.id,
            action="tarea_practica.archive",
            resource_type="tarea_practica",
            resource_id=tarea_id,
            changes={"estado": {"before": "published", "after": "archived"}},
        )
        self.session.add(audit)
        await self.session.flush()
        await self.session.refresh(obj)
        return obj

    async def new_version(
        self, parent_id: UUID, patch: TareaPracticaUpdate, user: User
    ) -> TareaPractica:
        parent = await self.repo.get_or_404(parent_id)
        if parent.estado not in ("published", "archived"):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    f"No se puede versionar una tarea en estado '{parent.estado}'; "
                    "publique la versión draft primero"
                ),
            )

        overrides = patch.model_dump(exclude_unset=True, exclude_none=True)

        new_id = uuid4()
        new_tarea = await self.repo.create({
            "id": new_id,
            "tenant_id": parent.tenant_id,
            "comision_id": parent.comision_id,
            "codigo": parent.codigo,
            "titulo": overrides.get("titulo", parent.titulo),
            "enunciado": overrides.get("enunciado", parent.enunciado),
            "inicial_codigo": overrides.get("inicial_codigo", parent.inicial_codigo),
            "fecha_inicio": overrides.get("fecha_inicio", parent.fecha_inicio),
            "fecha_fin": overrides.get("fecha_fin", parent.fecha_fin),
            "peso": overrides.get("peso", parent.peso),
            "rubrica": overrides.get("rubrica", parent.rubrica),
            "estado": "draft",
            "version": parent.version + 1,
            "parent_tarea_id": parent.id,
            "created_by": user.id,
        })

        audit = AuditLog(
            tenant_id=parent.tenant_id,
            user_id=user.id,
            action="tarea_practica.new_version",
            resource_type="tarea_practica",
            resource_id=new_id,
            changes={
                "parent_id": str(parent.id),
                "parent_version": parent.version,
                "new_version": parent.version + 1,
                "overrides": patch.model_dump(mode="json", exclude_unset=True),
            },
        )
        self.session.add(audit)
        await self.session.flush()
        return new_tarea

    async def list_versions(self, tarea_id: UUID) -> list[TareaPractica]:
        anchor = await self.repo.get_or_404(tarea_id)

        root = anchor
        while root.parent_tarea_id is not None:
            stmt = select(TareaPractica).where(TareaPractica.id == root.parent_tarea_id)
            result = await self.session.execute(stmt)
            parent = result.scalar_one_or_none()
            if parent is None:
                break
            root = parent

        chain: list[TareaPractica] = [root]
        seen: set[UUID] = {root.id}
        frontier: list[UUID] = [root.id]
        while frontier:
            stmt = select(TareaPractica).where(
                TareaPractica.parent_tarea_id.in_(frontier),
            )
            result = await self.session.execute(stmt)
            children = list(result.scalars().all())
            new_frontier: list[UUID] = []
            for child in children:
                if child.id in seen:
                    continue
                seen.add(child.id)
                chain.append(child)
                new_frontier.append(child.id)
            frontier = new_frontier

        chain.sort(key=lambda t: t.version)
        return chain

    async def get(self, id_: UUID) -> TareaPractica:
        return await self.repo.get_or_404(id_)

    async def list(
        self,
        comision_id: UUID | None = None,
        estado: str | None = None,
        limit: int = 50,
        cursor: UUID | None = None,
    ) -> list[TareaPractica]:
        filters: dict = {}
        if comision_id:
            filters["comision_id"] = comision_id
        if estado:
            filters["estado"] = estado
        return await self.repo.list(limit=limit, cursor=cursor, filters=filters)
