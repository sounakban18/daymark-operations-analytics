import { describeAudit, type Names } from '../audit';

jest.mock('../api', () => ({ ROLE_LABEL: { super_admin: 'Administrator', manager: 'Manager', member: 'Member' } }));

const names: Names = {
  person: (id) => ({ u1: 'Grace', u2: 'Arun' })[String(id)] ?? 'someone',
  chat: (id) => (id === 'g1' ? 'the chat "Production"' : 'a chat'),
  department: (id) => (id === 'd1' ? 'the department "Admin"' : 'a department'),
};
const actor = { display_name: 'Sounak' };

describe('describeAudit writes plain sentences from real audit rows', () => {
  it('role and status changes', () => {
    const row = (before: object, after: object) => ({
      action: 'organization_members.update',
      entity_type: 'organization_members',
      actor,
      metadata: { before: { user_id: 'u1', ...before }, after: { user_id: 'u1', ...after } },
    });
    expect(describeAudit(row({ role: 'member' }, { role: 'manager' }), names)).toBe("Sounak changed Grace's role from Member to Manager");
    expect(describeAudit(row({ status: 'active' }, { status: 'deactivated' }), names)).toBe('Sounak deactivated Grace');
    expect(describeAudit(row({ job_title: null }, { job_title: 'Lead' }), names)).toBe('Sounak set Grace\'s job title to "Lead"');
  });
  it('access grants use the human permission label and chat scope', () => {
    expect(
      describeAudit(
        {
          action: 'permission_grants.insert',
          entity_type: 'permission_grants',
          actor,
          metadata: { user_id: 'u2', permission: 'chat.read', group_id: 'g1' },
        },
        names,
      ),
    ).toBe('Sounak gave Arun "Read messages" in the chat "Production"');
    expect(
      describeAudit(
        {
          action: 'permission_grants.delete',
          entity_type: 'permission_grants',
          actor,
          metadata: { user_id: 'u2', permission: 'admin.members.invite', group_id: null },
        },
        names,
      ),
    ).toBe('Sounak removed "Invite members" from Arun');
  });
  it('invitations, memberships and archiving', () => {
    expect(
      describeAudit(
        { action: 'invitations.insert', entity_type: 'invitations', actor, metadata: { email: 'a@b.co', role: 'member' } },
        names,
      ),
    ).toBe('Sounak invited a@b.co as Member');
    expect(
      describeAudit(
        { action: 'department_members.insert', entity_type: 'department_members', actor, metadata: { user_id: 'u1', department_id: 'd1' } },
        names,
      ),
    ).toBe('Sounak added Grace to the department "Admin"');
    expect(
      describeAudit(
        {
          action: 'groups.update',
          entity_type: 'groups',
          actor,
          metadata: { before: { name: 'Ops', archived_at: null }, after: { name: 'Ops', archived_at: '2026-01-01' } },
        },
        names,
      ),
    ).toBe('Sounak archived the chat "Ops"');
  });
  it('never exposes unknown people or chats by id', () => {
    const s = describeAudit(
      { action: 'group_members.insert', entity_type: 'group_members', actor: null, metadata: { user_id: 'x', group_id: 'y' } },
      names,
    );
    expect(s).toBe('System added someone to a chat');
  });
});
