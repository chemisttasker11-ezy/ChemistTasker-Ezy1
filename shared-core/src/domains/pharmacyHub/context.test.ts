import { describe, expect, it, vi } from 'vitest';
import { fetchApi } from '../../transport/application';
import { fetchHubContext } from './api';

vi.mock('../../transport/application', () => ({ fetchApi: vi.fn() }));

const request = vi.mocked(fetchApi);
const empty = { pharmacies: [], organizations: [], community_groups: [], organization_groups: [] };

describe('Hub context envelope', () => {
  it('maps an authoritative empty context and allows the legacy optional Hub and defaults to be absent', async () => {
    request.mockResolvedValueOnce(empty);
    await expect(fetchHubContext()).resolves.toEqual({
      pharmacies: [], organizations: [], communityGroups: [], organizationGroups: [], chemisttaskerHubs: [],
    });
    expect(request).toHaveBeenCalledWith('/hub/context/');
  });

  it('maps a populated public Hub and retains valid null defaults', async () => {
    request.mockResolvedValueOnce({ ...empty, default_pharmacy_id: null, default_organization_id: null,
      chemisttasker_hubs: [{ key: 'public', label: 'Everyone', audience_type: 'PUBLIC' }] });
    await expect(fetchHubContext()).resolves.toMatchObject({ defaultPharmacyId: null, defaultOrganizationId: null,
      chemisttaskerHubs: [{ key: 'public', label: 'Everyone', audienceType: 'PUBLIC' }] });
  });

  it.each([null, undefined, 'not a context', [], {}, { ...empty, pharmacies: {} },
    { ...empty, organizations: null }, { ...empty, community_groups: 42 }, { ...empty, organization_groups: '' },
    { ...empty, chemisttasker_hubs: false },
  ].map(value => [value]))('rejects malformed context %j instead of inventing an empty Hub', async (value) => {
    request.mockResolvedValueOnce(value);
    await expect(fetchHubContext()).rejects.toThrow('Could not load Hub context.');
  });
});
