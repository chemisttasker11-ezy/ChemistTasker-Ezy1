import { describe, expect, it } from 'vitest';
import { mapShiftMemberStatus, mapShiftInterest } from './mappers';
import { candidateIndemnityLabel, normalizeShiftWorkProfile } from './workProfile';
import { normalizeVerification, skillEvidenceState, verificationRows, evidenceExplainer } from '../onboarding/verification';

describe('candidate profile contracts', () => {
  it('describes evidence from the backend summary; claims without certificates have no badge', () => {
    const profile = normalizeShiftWorkProfile({ id: 1, verification: { verified: true, overseas: false,
      badges: [{ code: 'QUALIFICATION', state: 'not_supplied' }, { code: 'ID', state: 'verified' }],
      skill_evidence: { VACCINATION: 'pending', FIRST_AID: 'not_supplied' } } });
    const summary = normalizeVerification(profile?.verification);
    expect(skillEvidenceState(summary, 'VACCINATION')).toBe('pending');
    expect(skillEvidenceState(summary, 'FRED')).toBeNull();
    const [qualification, id] = verificationRows(summary, 'employer');
    expect([qualification.stateLabel, id.stateLabel]).toEqual(['Not verified', 'Verified']);
    expect(qualification.explainer).toContain('no qualification certificate was supplied');
    expect(evidenceExplainer('not_supplied', 'worker')).toContain('You can still apply');
  });
  it('preserves work profiles through both member and interest projections', () => {
    const detail = {id:4,skills:['FRED','DAA'],role_label:'Technician',verified_skills:[],dispensary_qualification:'LEVEL_3',dispensary_qualification_verified:false};
    const member = mapShiftMemberStatus({user_id:4,name:'Worker',user_detail:detail} as any);
    const interest = mapShiftInterest({id:1,user:'Worker',user_detail:detail} as any);
    expect(member.userDetail).toEqual(interest.userDetail);
    expect(member.userDetail?.dispensaryQualificationVerified).toBe(false);
    expect(normalizeShiftWorkProfile(detail)?.roleLabel).toBe('Technician');
  });
  it('labels only the server-supplied optional cover status', () => {
    expect(candidateIndemnityLabel(normalizeShiftWorkProfile({ indemnity_status: 'shown' })?.indemnityStatus))
      .toBe('Indemnity cover: shown');
    expect(candidateIndemnityLabel('expired')).toBe('Indemnity cover: expired');
    expect(candidateIndemnityLabel('missing')).toBe('Indemnity cover: not shown');
    for (const status of [undefined, null, 'verified', 'pending']) {
      expect(candidateIndemnityLabel(status)).toBeNull();
    }
  });
  it('keeps anonymous profiles empty', () => {
    expect(normalizeShiftWorkProfile(null)).toBeNull();
    expect(normalizeShiftWorkProfile('Anonymous')).toBeNull();
  });
});
