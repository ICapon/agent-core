from fastapi import APIRouter

router = APIRouter()


@router.get(
    "/health",
    operation_id="getAgentHealth",
    summary="Estado del agente",
    description="Liveness del servicio del agente. No requiere autenticacion.",
    responses={
        200: {"description": "Servicio activo.", "content": {"application/json": {"example": {"status": "ok"}}}}
    },
)
async def health() -> dict:
    return {"status": "ok"}
