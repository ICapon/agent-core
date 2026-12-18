"""Schemas de la memoria larga (`/memories`) y validacion de contenido compartida con las tools. Dueno: KAN-105."""

import re
import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

MemoryKind = Literal["rule", "preference", "fact"]
MemoryScope = Literal["tenant", "restaurant"]

MEMORY_CONTENT_MAX_CHARS = 500

MEM_ID_EX = "8d3f6b2a-4c1e-4f7a-9b0d-2e5c7a1f3b64"
RESTAURANT_ID_EX = "9a1c5f70-2e4b-4c68-8f0a-5d3e7b1c2a44"
USER_ID_EX = "1b7c2d9e-3f4a-4b5c-8d6e-7f8a9b0c1d2e"
MSG_ID_EX = "b7e1c0a2-5f3d-4e8a-9c21-7a6d4f2e1b90"

# Datos personales de clientes finales que nunca se guardan como memoria (plan 2228237, privacidad).
_EMAIL = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+")
_PHONE = re.compile(r"(?:\+?\d[\s().-]?){10,}")
_SPACES = re.compile(r"\s+")


class MemoryContentError(ValueError):
    """Contenido de memoria invalido (vacio, demasiado largo o con datos personales)."""


def clean_memory_content(raw: str) -> str:
    """Normaliza espacios y valida: no vacio, <= MEMORY_CONTENT_MAX_CHARS y sin correos ni telefonos."""
    content = _SPACES.sub(" ", raw).strip()
    if not content:
        raise MemoryContentError("La memoria no puede estar vacia")
    if len(content) > MEMORY_CONTENT_MAX_CHARS:
        raise MemoryContentError(f"La memoria no puede superar {MEMORY_CONTENT_MAX_CHARS} caracteres")
    if _EMAIL.search(content) or _PHONE.search(content):
        raise MemoryContentError("La memoria no debe contener datos personales (correos o telefonos)")
    return content


def _content_field(description: str, **kw):
    return Field(min_length=1, max_length=MEMORY_CONTENT_MAX_CHARS, description=description, **kw)


class MemoryOut(BaseModel):
    model_config = ConfigDict(
        from_attributes=True,
        json_schema_extra={
            "examples": [
                {
                    "id": MEM_ID_EX,
                    "kind": "rule",
                    "content": "Nunca subas el precio de las bebidas",
                    "scope": "restaurant",
                    "restaurant_id": RESTAURANT_ID_EX,
                    "embedding_model": "text-embedding-3-small",
                    "source_message_id": MSG_ID_EX,
                    "created_by": USER_ID_EX,
                    "created_at": "2026-11-27T10:00:00Z",
                    "updated_at": "2026-11-27T10:00:00Z",
                }
            ]
        },
    )

    id: uuid.UUID
    kind: MemoryKind = Field(description="rule (regla), preference (preferencia) o fact (hecho del negocio).")
    content: str = Field(description="Texto en lenguaje natural.")
    scope: MemoryScope = Field(description="tenant: aplica a todo el negocio; restaurant: solo a `restaurant_id`.")
    restaurant_id: uuid.UUID | None = Field(description="Restaurante de la memoria; null si el alcance es tenant.")
    embedding_model: str = Field(description="Modelo con el que se calculo el embedding (A1).")
    source_message_id: uuid.UUID | None = Field(
        description="Mensaje del chat que origino la memoria; null si se creo desde el panel/API."
    )
    created_by: uuid.UUID = Field(description="Usuario que la creo.")
    created_at: datetime
    updated_at: datetime


class MemoryPage(BaseModel):
    model_config = ConfigDict(
        json_schema_extra={
            "examples": [
                {
                    "items": [
                        {
                            "id": MEM_ID_EX,
                            "kind": "rule",
                            "content": "Nunca subas el precio de las bebidas",
                            "scope": "restaurant",
                            "restaurant_id": RESTAURANT_ID_EX,
                            "embedding_model": "text-embedding-3-small",
                            "source_message_id": None,
                            "created_by": USER_ID_EX,
                            "created_at": "2026-11-27T10:00:00Z",
                            "updated_at": "2026-11-27T10:00:00Z",
                        }
                    ],
                    "next_cursor": None,
                }
            ]
        }
    )

    items: list[MemoryOut] = Field(description="Memorias de la mas reciente a la mas antigua.")
    next_cursor: str | None = Field(description="Cursor opaco para la siguiente pagina; null si no hay mas.")


class MemoryCreate(BaseModel):
    model_config = ConfigDict(
        json_schema_extra={
            "examples": [
                {
                    "content": "Nunca subas el precio de las bebidas",
                    "kind": "rule",
                    "restaurant_id": RESTAURANT_ID_EX,
                },
                {"content": "Preferimos promociones los martes", "kind": "preference"},
            ]
        }
    )

    content: str = _content_field("Regla, preferencia o hecho del negocio. Sin datos personales de clientes.")
    kind: MemoryKind = Field(default="rule", description="Tipo de memoria.")
    restaurant_id: uuid.UUID | None = Field(
        default=None,
        description=(
            "Restaurante al que aplica (se valida contra el tenant del JWT). Si se omite, aplica a todo el negocio."
        ),
    )

    @field_validator("content")
    @classmethod
    def _clean(cls, v: str) -> str:
        return clean_memory_content(v)


class MemoryPatch(BaseModel):
    model_config = ConfigDict(
        json_schema_extra={
            "examples": [{"content": "Nunca subas el precio de las bebidas ni de los postres"}, {"kind": "fact"}]
        }
    )

    content: str | None = _content_field("Nuevo texto (recalcula el embedding).", default=None)
    kind: MemoryKind | None = Field(default=None, description="Nuevo tipo.")

    @field_validator("content")
    @classmethod
    def _clean(cls, v: str | None) -> str | None:
        return None if v is None else clean_memory_content(v)

    @model_validator(mode="after")
    def _not_empty(self) -> "MemoryPatch":
        if self.content is None and self.kind is None:
            raise ValueError("Indica al menos `content` o `kind`")
        return self
