import { fireEvent, render, screen } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import Members from '@/app/(app)/admin/members/index';
import Detail from '@/app/(app)/admin/members/[userId]';
import Invite from '@/app/(app)/admin/members/invite';
import { effectivePermissions, visibleNav } from '@/lib/permissions';
import { ThemeProvider } from '@/theme/ThemeProvider';

// Shape returned by admin_list_members() for the provisioned super admin.
const mockMe = {
  user_id: 'u1',
  display_name: 'Sample Admin',
  email: 'admin@example.test',
  role: 'super_admin',
  status: 'active',
  job_title: null,
  is_platform_owner: false,
  departments: ['Administration Department', 'Production Department'],
  created_at: '2026-10-27T07:11:37Z',
  last_sign_in_at: '2026-10-27T07:16:13Z',
  avatar_path: null,
};

const mockPerms = effectivePermissions('super_admin', []);
const mockAccount = {
  userId: 'u1',
  email: mockMe.email,
  profile: { display_name: mockMe.display_name },
  membership: { role: 'super_admin', status: 'active', job_title: null },
  orgName: 'Daymark',
  isPlatformOwner: false,
  perms: mockPerms,
  nav: visibleNav(mockPerms),
  departments: mockMe.departments,
  mustChangePassword: false,
};

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => false }),
  useLocalSearchParams: () => ({ userId: 'u1' }),
  useFocusEffect: jest.fn(),
  Link: ({ children }: { children: unknown }) => children,
}));
jest.mock('@/providers/AuthProvider', () => {
  const { can } = jest.requireActual('@/lib/permissions');
  return {
    useAuth: () => ({ account: mockAccount, can: (p: string, g?: string | null, o?: boolean) => can(mockAccount.perms, p, g, o) }),
    useAccount: () => mockAccount,
  };
});
let mockList: unknown[] = [mockMe];
const mockUpdate = { mutateAsync: jest.fn(() => Promise.resolve()), isPending: false };
const mockQ = (data: unknown) => ({ data, isLoading: false, error: null, isRefetching: false, refetch: jest.fn() });
const mockM = () => ({ mutateAsync: jest.fn(), isPending: false });
jest.mock('@/features/admin/api', () => ({
  ...jest.requireActual('@/features/admin/api'),
  useMembers: () => mockQ(mockList),
  useInvitations: () => mockQ([]),
  useCancelInvitation: () => mockM(),
  useAllGroups: () => mockQ([]),
  useDepartments: () => mockQ([{ id: 'd1', name: 'Production Department', archived_at: null }]),
  useMemberDepartmentMutations: () => ({ add: mockM(), remove: mockM() }),
  useInvite: () => mockM(),
  useUpdateMember: () => mockUpdate,
  useMemberAccess: () => mockQ({ grants: [], groups: [] }),
  useGrantMutations: () => ({ grant: mockM(), revoke: mockM() }),
  useGroupMutations: () => ({ create: mockM(), update: mockM(), addMember: mockM(), removeMember: mockM() }),
}));
jest.mock('@/features/tasks/api', () => ({ ...jest.requireActual('@/features/tasks/api'), useMyGroups: () => mockQ([]) }));

const wrap = (el: ReactElement) => render(<ThemeProvider>{el}</ThemeProvider>);

describe('admin member screens render for a super admin', () => {
  it('members list', async () => {
    await wrap(<Members />);
    expect(await screen.findAllByText('Members')).toBeTruthy();
    expect(screen.getByLabelText('How access works')).toBeTruthy();
    // Own row: no quick actions (nobody changes their own role or status).
    expect(screen.queryByLabelText(/More actions for/)).toBeNull();
    expect(screen.getByText(/1 active · 0 waiting · 0 deactivated/)).toBeTruthy();
  });
  it('invite', async () => {
    await wrap(<Invite />);
    expect(await screen.findByText('Send invitation')).toBeTruthy();
    // Job title and departments wait behind More options; super admins hold admin.departments.manage, so they're offered.
    await fireEvent.press(screen.getByLabelText('More options'));
    expect(await screen.findByLabelText('Add to Production Department')).toBeTruthy();
  });
  it('member detail', async () => {
    await wrap(<Detail />);
    expect(await screen.findByText('What they can use')).toBeTruthy();
    expect(screen.getByText('Departments')).toBeTruthy();
  });
  it('quick actions: making someone a super admin asks for confirmation first', async () => {
    mockList = [mockMe, { ...mockMe, user_id: 'u2', display_name: 'Grace', email: 'grace@example.test', role: 'manager', departments: [] }];
    await wrap(<Members />);
    await fireEvent.press(await screen.findByLabelText('More actions for Grace'));
    await fireEvent.press(screen.getByLabelText('Administrator'));
    expect(mockUpdate.mutateAsync).not.toHaveBeenCalled();
    expect(screen.getByText('Make Grace an administrator?')).toBeTruthy();
    await fireEvent.press(screen.getByText('Make administrator'));
    expect(mockUpdate.mutateAsync).toHaveBeenCalledWith({ role: 'super_admin' });
    mockList = [mockMe];
  });
});
