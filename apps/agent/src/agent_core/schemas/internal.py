import uuid

from pydantic import BaseModel, Field


class TenantDataDeletedOut(BaseModel):
    tenant_id: uuid.UUID
    user_id: uuid.UUID | None = Field(default=None, description="Presente si el borrado se limito a un usuario.")
    conversations_deleted: int = Field(ge=0)
    messages_deleted: int = Field(ge=0)
    checkpoint_threads_deleted: int = Field(ge=0, description="Hilos de LangGraph cuyos checkpoints se borraron.")

    model_config = {
        "json_schema_extra": {
            "examples": [
                {
                    "tenant_id": "0b6f3a52-7c1e-4d0e-9a55-3f1d2c8b7e10",
                    "user_id": None,
                    "conversations_deleted": 4,
                    "messages_deleted": 37,
                    "checkpoint_threads_deleted": 4,
                }
            ]
        }
    }
