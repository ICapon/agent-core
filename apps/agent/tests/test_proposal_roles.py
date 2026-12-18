"""KAN-279: solo owner/admin/approver deciden propuestas (el rol se consulta a la App API; unitarios, sin red)."""

import uuid

import pytest

from agent_core.services.business_client import BusinessClientError
from agent_core.services.errors import ForbiddenError, ServiceUnavailableError
from agent_core.services.proposals import ProposalService


class _Roles:
    def __init__(self, role=None, boom=False):
        self.role, self.boom, self.calls = role, boom, []

    async def get_member_role(self, tenant_id, user_id):
        self.calls.append((tenant_id, user_id))
        if self.boom:
            raise BusinessClientError("down")
        return self.role


def _principal():
    return type("P", (), {"tenant_id": uuid.uuid4(), "user_id": uuid.uuid4()})()


@pytest.mark.parametrize("role", ["owner", "admin", "approver"])
async def test_approver_roles_pass(role):
    client = _Roles(role)
    p = _principal()
    await ProposalService(lambda: None, graph=None, business_client=client)._require_approver(p)
    assert client.calls == [(p.tenant_id, p.user_id)]


@pytest.mark.parametrize("role", ["proposer", "viewer", None])
async def test_other_roles_and_non_members_are_forbidden(role):
    service = ProposalService(lambda: None, graph=None, business_client=_Roles(role))
    with pytest.raises(ForbiddenError):
        await service._require_approver(_principal())


async def test_role_lookup_failure_fails_closed():
    service = ProposalService(lambda: None, graph=None, business_client=_Roles(boom=True))
    with pytest.raises(ServiceUnavailableError):
        await service._require_approver(_principal())


async def test_decide_rejects_a_viewer_before_touching_the_database(monkeypatch):
    service = ProposalService(lambda: (_ for _ in ()).throw(AssertionError("no debe tocar la BD")), graph=None, business_client=_Roles("viewer"))
    for decision in ("approved", "rejected"):
        with pytest.raises(ForbiddenError):
            await service.decide(_principal(), uuid.uuid4(), decision, None)


async def test_without_business_client_the_check_is_skipped():
    await ProposalService(lambda: None, graph=None, business_client=None)._require_approver(_principal())
