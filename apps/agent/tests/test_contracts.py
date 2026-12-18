"""Contratos congelados en KAN-96: partes tipadas de mensajes, eventos SSE del chat y su publicacion en el spec."""

import uuid
from typing import get_args

import pytest
from pydantic import ValidationError

from agent_core.main import create_app
from agent_core.schemas.chat import (
    SSE_EVENT_MODELS,
    SSE_EVENT_NAMES,
    ChatInterruptEvent,
    ChatTitleEvent,
    ChatToolCallEvent,
    ChatToolResultEvent,
    ChatUsageEvent,
)
from agent_core.schemas.parts import (
    CONTENT_VERSION,
    PART_MODELS,
    PART_TYPES,
    TOOL_RESULT_SUMMARY_MAX,
    ProposalRefPart,
    TextPart,
    ToolCallPart,
    ToolResultPart,
    dump_parts,
    parse_parts,
)

# ---------- partes ----------


def test_part_types_match_models():
    assert CONTENT_VERSION == 1
    assert tuple(get_args(m.model_fields["type"].annotation)[0] for m in PART_MODELS) == PART_TYPES


def test_legacy_text_content_is_valid_v1():
    """El contenido guardado antes de 0003 (`[{"type": "text", ...}]`) ya cumple el esquema v1."""
    parts = parse_parts([{"type": "text", "text": "Sube 10% las hamburguesas"}])
    assert parts == [TextPart(text="Sube 10% las hamburguesas")]
    assert dump_parts(parts) == [{"type": "text", "text": "Sube 10% las hamburguesas"}]


def test_assistant_message_groups_tool_parts_in_order():
    pid = uuid.uuid4()
    content = [
        {"type": "tool_call", "id": "call_1", "name": "get_restaurant", "args": {"restaurant_id": None}},
        {"type": "tool_result", "id": "call_1", "name": "get_restaurant", "ok": True, "summary": "2 sucursales"},
        {"type": "proposal_ref", "proposal_id": str(pid)},
        {"type": "text", "text": "Listo."},
    ]
    parts = parse_parts(content)
    assert [type(p) for p in parts] == [ToolCallPart, ToolResultPart, ProposalRefPart, TextPart]
    assert parts[2].proposal_id == pid
    dumped = dump_parts(parts)
    assert dumped[1] == {**content[1], "ref": None}
    assert dumped[2] == {"type": "proposal_ref", "proposal_id": str(pid)}


def test_unknown_part_type_is_rejected():
    with pytest.raises(ValidationError):
        parse_parts([{"type": "video", "url": "x"}])
    with pytest.raises(ValidationError):
        parse_parts([{"text": "sin tipo"}])


def test_tool_result_summary_is_truncated():
    part = ToolResultPart(id="c", ok=True, summary="x" * (TOOL_RESULT_SUMMARY_MAX + 500))
    assert len(part.summary) == TOOL_RESULT_SUMMARY_MAX
    assert part.summary.endswith("…")
    assert ToolResultPart(id="c", ok=False, summary="corto").summary == "corto"


# ---------- eventos SSE ----------

EXPECTED_EVENTS = ("meta", "delta", "done", "error", "tool_call", "tool_result", "interrupt", "title", "usage")


def test_sse_event_registry():
    assert tuple(SSE_EVENT_MODELS) == EXPECTED_EVENTS
    assert {SSE_EVENT_NAMES[m]: m for m in SSE_EVENT_MODELS.values()} == SSE_EVENT_MODELS


def test_tool_events_have_same_shape_as_parts():
    """El cliente puede anadir el `data` de tool_call/tool_result tal cual a las partes del mensaje en curso."""
    call = ChatToolCallEvent(id="call_1", name="list_restaurants", args={})
    result = ChatToolResultEvent(id="call_1", name="list_restaurants", ok=True, summary="3 restaurantes")
    assert parse_parts([call.model_dump(mode="json"), result.model_dump(mode="json")]) == [
        ToolCallPart(id="call_1", name="list_restaurants", args={}),
        ToolResultPart(id="call_1", name="list_restaurants", ok=True, summary="3 restaurantes"),
    ]


def test_new_event_payloads():
    pid, cid = uuid.uuid4(), uuid.uuid4()
    assert ChatInterruptEvent(proposal_id=pid, kind="holiday_hours").model_dump(mode="json") == {
        "proposal_id": str(pid),
        "kind": "holiday_hours",
    }
    assert ChatTitleEvent(conversation_id=cid, title="Precios").model_dump(mode="json") == {
        "conversation_id": str(cid),
        "title": "Precios",
    }
    usage = ChatUsageEvent(model=None, input_tokens=None, output_tokens=None, latency_ms=12)
    assert usage.model_dump() == {"model": None, "input_tokens": None, "output_tokens": None, "latency_ms": 12}
    with pytest.raises(ValidationError):
        ChatUsageEvent(model="m", input_tokens=-1, output_tokens=0, latency_ms=0)


# ---------- spec OpenAPI ----------


@pytest.fixture(scope="module")
def spec():
    return create_app().openapi()


def test_spec_publishes_all_sse_event_schemas(spec):
    schemas = spec["components"]["schemas"]
    for model in SSE_EVENT_MODELS.values():
        assert model.__name__ in schemas
        assert "$defs" not in schemas[model.__name__]
    events = spec["paths"]["/api/agent/v1/chat"]["post"]["responses"]["200"]["content"]["text/event-stream"][
        "x-sse-events"
    ]
    assert events == {name: {"$ref": f"#/components/schemas/{m.__name__}"} for name, m in SSE_EVENT_MODELS.items()}
    # El discriminador de las partes es obligatorio en el spec (tipos generados con `type` no opcional).
    assert "type" in schemas["ChatToolCallEvent"]["required"]


def test_spec_declares_extension_point_tags(spec):
    tags = {t["name"] for t in spec["tags"]}
    assert {"chat", "conversations", "messages", "memories", "proposals", "health", "internal"} <= tags
