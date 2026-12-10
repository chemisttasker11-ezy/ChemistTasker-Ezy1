// Membership Applications Panel - Mobile
// Displays and manages pending membership applications

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, StyleSheet, ScrollView } from 'react-native';
import {
  Card,
  Chip,
  Text,
  Button,
} from 'react-native-paper';
import { BrandActivityIndicator as ActivityIndicator } from '@/components/ui/BrandActivityIndicator';
import {
    fetchMembershipApplicationsService,
    rejectMembershipApplicationService,
    type MembershipApplication,
    type MembershipDTO,
} from '@chemisttasker/shared-core';
import { surfaceTokens } from './types';
import MembershipApplicationReviewDialog from './MembershipApplicationReviewDialog';
import { useAuth } from '@/context/AuthContext';
import { getSessionGeneration } from '@/utils/authSession';
import { colors, themed } from '@/constants/tokens';

type ApplicationCategory = 'FULL_PART_TIME' | 'LOCUM_CASUAL';
const DEFAULT_EMPLOYMENT_TYPES = ['FULL_TIME', 'PART_TIME', 'CASUAL'];

const deriveLocumEmploymentType = (role?: string) =>
    String(role || '').toUpperCase() === 'PHARMACIST' ? 'LOCUM' : 'SHIFT_HERO';

const readMembershipValue = (membership: MembershipDTO, camelKey: string, snakeKey: string) =>
    (membership as any)?.[camelKey] ?? (membership as any)?.[snakeKey] ?? '';

const membershipDisplayName = (membership: MembershipDTO) => {
    const userDetails = (membership as any).userDetails ?? (membership as any).user_details ?? {};
    const first = userDetails.firstName ?? userDetails.first_name;
    const last = userDetails.lastName ?? userDetails.last_name;
    return (
        readMembershipValue(membership, 'invitedName', 'invited_name') ||
        (membership as any).name ||
        [first, last].filter(Boolean).join(' ') ||
        'Invited team member'
    );
};

const membershipEmail = (membership: MembershipDTO) => {
    const userDetails = (membership as any).userDetails ?? (membership as any).user_details ?? {};
    return userDetails.email || (membership as any).email || '';
};

export function PendingDirectInvitationsPanel({
    memberships,
    title,
}: {
    memberships: MembershipDTO[];
    title: string;
}) {
    const pendingMemberships = memberships.filter((membership) => {
        const status = String((membership as any).status || '').toUpperCase();
        const active = ((membership as any).is_active ?? (membership as any).isActive) !== false;
        return status === 'PENDING' || (!status && !active);
    });

    if (!pendingMemberships.length) {
        return null;
    }

    return (
        <View style={styles.container}>
            <Text style={styles.title}>{title}</Text>
            {pendingMemberships.map((membership) => {
                const role = String((membership as any).role || '').replace(/_/g, ' ');
                const workType = String(readMembershipValue(membership, 'employmentType', 'employment_type') || '').replace(/_/g, ' ');
                const jobTitle = readMembershipValue(membership, 'jobTitle', 'job_title');
                return (
                    <Card key={membership.id} style={styles.card}>
                        <Card.Content>
                            <Text style={styles.applicantName}>{membershipDisplayName(membership)}</Text>
                            {membershipEmail(membership) ? <Text style={styles.applicantEmail}>{membershipEmail(membership)}</Text> : null}
                            <View style={styles.details}>
                                {role ? <Text style={styles.detailText}>Role: {role}</Text> : null}
                                {workType ? <Text style={styles.detailText}>Work type: {workType}</Text> : null}
                                {jobTitle ? <Text style={styles.detailText}>Job title: {jobTitle}</Text> : null}
                                <Text style={styles.detailText}>Waiting for team member response</Text>
                            </View>
                        </Card.Content>
                    </Card>
                );
            })}
        </View>
    );
}

interface MembershipApplicationsPanelProps {
    pharmacyId: string;
    category: ApplicationCategory;
    title?: string;
    allowedEmploymentTypes?: string[];
    defaultEmploymentType?: string;
    onApproved?: () => void;
    onNotification?: (message: string, severity: 'success' | 'error') => void;
}

export default function MembershipApplicationsPanel(props: MembershipApplicationsPanelProps) {
    const { user } = useAuth();
    const generation = getSessionGeneration();
    const scope = JSON.stringify([user?.id, user?.role, user?.memberships, user?.admin_assignments,
        generation, props.pharmacyId, props.category]);
    const liveScope = useRef(scope); liveScope.current = scope;
    const isCurrent = useCallback(() => liveScope.current === scope && getSessionGeneration() === generation, [scope, generation]);
    if (!user?.id) return null;
    return <ScopedApplicationsPanel key={scope} {...props} isCurrent={isCurrent} />;
}

function ScopedApplicationsPanel({
    pharmacyId,
    category,
    title = 'Pending Applications',
    allowedEmploymentTypes = DEFAULT_EMPLOYMENT_TYPES,
    defaultEmploymentType = 'CASUAL',
    onApproved,
    onNotification,
    isCurrent,
}: MembershipApplicationsPanelProps & { isCurrent: () => boolean }) {
    const [applications, setApplications] = useState<MembershipApplication[]>([]);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState('');
    const [processingId, setProcessingId] = useState<string | number | null>(null);
    const [reviewing, setReviewing] = useState<MembershipApplication | null>(null);
    const alive = useRef(true), request = useRef(0), mutating = useRef(false);
    const current = useCallback(() => alive.current && isCurrent(), [isCurrent]);
    useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

    const readValue = (app: MembershipApplication, camelKey: string, snakeKey: string) =>
        (app as any)?.[camelKey] ?? (app as any)?.[snakeKey] ?? '';

    const paymentProfile = (app: MembershipApplication) =>
        ((app as any)?.paymentProfileStatus ?? (app as any)?.payment_profile_status ?? null) as null | {
            paymentPreference?: string | null;
            payrollReady?: boolean;
            invoiceReady?: boolean;
            missingFields?: string[];
            status?: string;
        };

    const paymentLabel = (profile: ReturnType<typeof paymentProfile>) => {
        if (!profile) return 'Payment profile unavailable';
        if (profile.paymentPreference === 'TFN') {
            return profile.payrollReady ? 'TFN · payroll ready' : 'TFN · payroll setup incomplete';
        }
        if (profile.paymentPreference === 'ABN') {
            return profile.invoiceReady ? 'ABN · invoice ready' : 'ABN · invoice setup incomplete';
        }
        if (profile.status === 'ACCOUNT_NOT_LINKED') return 'Worker account not linked';
        if (profile.status === 'ONBOARDING_INCOMPLETE') return 'Worker onboarding incomplete';
        return 'Payment preference required';
    };

    const loadApplications = useCallback(async () => {
        if (!current()) return;
        const sequence = ++request.current;
        const active = () => current() && sequence === request.current;
        setLoading(true);
        setLoadError('');
        try {
            const results = await fetchMembershipApplicationsService({ status: 'PENDING' });
            if (!active()) return;
            const filtered = results.filter(
                (app: MembershipApplication) =>
                    String(app.pharmacy) === String(pharmacyId) && app.category === category
            );
            setApplications(filtered);
        } catch (error: any) {
            if (!active()) return;
            const detail = error?.response?.data?.detail || error?.message || 'Failed to load pending applications.';
            setLoadError(detail);
            onNotification?.(detail, 'error');
        } finally {
            if (active()) setLoading(false);
        }
    }, [pharmacyId, category, current, onNotification]);

    useEffect(() => {
        void loadApplications();
    }, [loadApplications]);

    const handleReject = async (applicationId: string | number) => {
        if (!current() || mutating.current || !applications.some(app => String(app.id) === String(applicationId))) return;
        mutating.current = true;
        setProcessingId(applicationId);
        try {
            await rejectMembershipApplicationService(String(applicationId));
            if (!current()) return;
            onNotification?.('Application rejected', 'success');
            await loadApplications();
        } catch (error: any) {
            if (!current()) return;
            const data = error?.response?.data;
            const detail = data?.detail || error?.message;
            onNotification?.(detail || 'Failed to reject application', 'error');
        } finally {
            mutating.current = false;
            if (current()) setProcessingId(null);
        }
    };

    if (loading) {
        return (
            <View style={styles.loadingContainer}>
                <ActivityIndicator size="large" color={surfaceTokens.primary} />
                <Text>Loading applications...</Text>
            </View>
        );
    }

    if (loadError) {
        return (
            <View style={styles.container}>
                <Text style={styles.errorText}>{loadError}</Text>
                <Button onPress={() => void loadApplications()}>Retry applications</Button>
            </View>
        );
    }

    if (applications.length === 0) {
        return null; // Don't show panel if no applications
    }

    return (
        <View style={styles.container}>
            <Text style={styles.title}>{title}</Text>
            <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
                {applications.map((app) => {
                    const applicantName =
                        [app.firstName, app.lastName].filter(Boolean).join(' ') || 'Applicant';
                    const username = readValue(app, 'username', 'username');
                    const jobTitle = readValue(app, 'jobTitle', 'job_title');
                    const mobileNumber = readValue(app, 'mobileNumber', 'mobile_number');
                    const dateOfBirth = readValue(app, 'dateOfBirth', 'date_of_birth');
                    const profile = paymentProfile(app);
                    const payrollEnabled = Boolean((app as any)?.payrollEnabled ?? (app as any)?.payroll_enabled);
                    const classification =
                        readValue(app, 'pharmacistAwardLevel', 'pharmacist_award_level') ||
                        readValue(app, 'otherstaffClassificationLevel', 'otherstaff_classification_level') ||
                        readValue(app, 'internHalf', 'intern_half') ||
                        readValue(app, 'studentYear', 'student_year');

                    return (
                        <Card key={app.id} style={styles.card}>
                            <Card.Content>
                                <View style={styles.cardHeader}>
                                    <View style={styles.applicantInfo}>
                                        <Text style={styles.applicantName}>{applicantName}</Text>
                                        <Text style={styles.applicantEmail}>{app.email}</Text>
                                    </View>
                                </View>

                                <View style={styles.details}>
                                    <Text style={styles.detailText}>Role: {app.role || 'N/A'}</Text>
                                    {username ? <Text style={styles.detailText}>Username: {username}</Text> : null}
                                    {jobTitle ? <Text style={styles.detailText}>Job title: {jobTitle}</Text> : null}
                                    {mobileNumber ? <Text style={styles.detailText}>Mobile: {mobileNumber}</Text> : null}
                                    {dateOfBirth ? <Text style={styles.detailText}>Date of birth: {dateOfBirth}</Text> : null}
                                    {classification ? <Text style={styles.detailText}>Classification: {classification}</Text> : null}
                                    <View style={styles.chipRow}>
                                        <Chip compact>{paymentLabel(profile)}</Chip>
                                        {app.category === 'FULL_PART_TIME' ? (
                                            <Chip compact>{payrollEnabled ? 'ChemistTasker Payroll on' : 'External payroll'}</Chip>
                                        ) : null}
                                    </View>
                                    {profile?.missingFields?.length ? (
                                        <Text style={styles.warningText}>
                                            Payment setup still needed: {profile.missingFields.map((field) => field.replaceAll('_', ' ')).join(', ')}
                                        </Text>
                                    ) : null}
                                </View>

                                <View style={styles.actions}>
                                    <Button
                                        mode="contained"
                                        onPress={() => { if (current() && !mutating.current) setReviewing(app); }}
                                        disabled={!!processingId}
                                        compact
                                    >
                                        Review
                                    </Button>
                                    <Button
                                        mode="outlined"
                                        onPress={() => handleReject(app.id)}
                                        disabled={!!processingId}
                                        compact
                                        textColor={surfaceTokens.error}
                                    >
                                        Reject
                                    </Button>
                                </View>
                            </Card.Content>
                        </Card>
                    );
                })}
            </ScrollView>
            <MembershipApplicationReviewDialog
                visible={Boolean(reviewing)}
                application={reviewing}
                allowedEmploymentTypes={allowedEmploymentTypes}
                defaultEmploymentType={
                    reviewing?.category === 'LOCUM_CASUAL'
                        ? deriveLocumEmploymentType(reviewing?.role)
                        : defaultEmploymentType
                }
                onDismiss={() => { if (current()) setReviewing(null); }}
                onUpdated={(updated) => {
                    if (!current()) return;
                    setReviewing(updated);
                    setApplications((rows) => rows.map((row) => row.id === updated.id ? updated : row));
                }}
                onApproved={async () => {
                    if (!current()) return;
                    setReviewing(null);
                    onApproved?.();
                    await loadApplications();
                }}
                onNotification={(message, severity) => { if (current()) onNotification?.(message, severity); }}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        marginTop: 24,
        padding: 16,
        backgroundColor: surfaceTokens.bgDark,
    },
    title: {
        fontSize: 18,
        fontWeight: '600',
        marginBottom: 16,
    },
    loadingContainer: {
        padding: 32,
        alignItems: 'center',
        gap: 12,
    },
    list: {
        maxHeight: 400,
    },
    listContent: {
        paddingBottom: 16,
    },
    card: {
        marginBottom: 12,
        backgroundColor: surfaceTokens.bg,
    },
    cardHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
        marginBottom: 12,
    },
    applicantInfo: {
        flex: 1,
    },
    applicantName: {
        fontSize: 16,
        fontWeight: '600',
        marginBottom: 4,
    },
    applicantEmail: {
        fontSize: 14,
        color: surfaceTokens.textMuted,
    },
    statusChip: {
        height: 28,
    },
    details: {
        marginBottom: 12,
        gap: 4,
    },
    detailText: {
        fontSize: 14,
        marginBottom: 4,
    },
    chipRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8,
        marginTop: 4,
    },
    warningText: {
        fontSize: 13,
        color: themed('#92400E', colors.status.amber.fg),
        marginTop: 4,
    },
    actions: {
        flexDirection: 'row',
        gap: 8,
    },
    errorText: {
        color: surfaceTokens.error,
        fontSize: 14,
    },
});
