import { ProprietorFields, ProprietorVerification } from './ProprietorVerification';
import { PharmacyProfileFields } from './PharmacyProfileFields';
import { PharmacySoftwareFields } from './PharmacySoftwareFields';
// Pharmacy Form - Create/Edit Pharmacy
// Full Parity with Web Dashboard
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
    KeyboardAvoidingView,
    Platform,
    ScrollView,
    View,
    TouchableOpacity,
    useWindowDimensions,
    Alert,
    Linking,
} from 'react-native';
import {
  Button,
  RadioButton,
  Surface,
  Text,
  TextInput,
  Switch,
  Chip,
  Checkbox,
  HelperText,
  Menu,
  Portal,
} from 'react-native-paper';
import { ContentState } from '@/components/ui';
import { getSessionGeneration } from '@/utils/authSession';
import { BrandActivityIndicator as ActivityIndicator } from '@/components/ui/BrandActivityIndicator';
import { GuardedTimePickerModal as TimePickerModal } from '@/components/security/GuardedModal';
import { SafeAreaView } from 'react-native-safe-area-context';
import { usePathname, useRouter } from 'expo-router';
import * as DocumentPicker from 'expo-document-picker';
import { LinearGradient } from 'expo-linear-gradient';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import {
    ApiError,
    emptyProprietorInput, proprietorInput, proprietorInputChanged, proprietorInputError,
    type PharmacyProprietorStatus,
    createPharmacy,
    updatePharmacy,
    getPharmacyById,
    getPharmacyBookingImpact,
    lookupPharmacyAbn,
    appendPharmacyFormFields,
    verifyPharmacyWriteReadback,
    type SkillsRegistry,
} from '@chemisttasker/shared-core';
import registry from '@chemisttasker/shared-core/skills_registry.json';
import { surfaceTokens } from './types';
import GooglePlacesInput from './GooglePlacesInput';
import { useUnsavedChangesGuard } from '../forms/useUnsavedChangesGuard';
import { idempotencyKey } from '../../../features/parity/utils';
import {
    type PharmacyFormProps,
    STATES,
    EMPLOYMENT_TYPES,
    ROLE_OPTIONS,
    prettifyOptionLabel,
    RATE_TYPES,
    RATE_MINIMUM_EXAMPLE,
    GOVERNMENT_AWARD_GUIDE_URL,
    TABS,
    parseTimeValue,
    formatTimeValue,
    normalizeCoord,
    formatApiError,
    formatDate,
    formatDateTime,
} from './PharmacyForm.config';
import { styles } from './PharmacyForm.styles';
import { SegmentTabs, tabPanelProps } from '@/components/ui/SegmentTabs';
import HoursRow from './PharmacyHoursRow';

export default function PharmacyForm({
    mode,
    pharmacyId,
    onSuccess,
    onCancel,
    onBackToPharmacies,
    onEditSignIn,
    onContinueLater,
    showSetupHero = false,
}: PharmacyFormProps) {
    const { width, fontScale } = useWindowDimensions();
    const compactSetupHero = width <= 360 || fontScale >= 1.4;
    const router = useRouter();
    const initialPharmacyId = pharmacyId ? String(pharmacyId) : null;
    const initialStateRef = useRef({
        employmentTypes: [] as string[],
        existingFiles: { approval: null, sops: null, induction: null, sump: null } as {
            approval: string | null;
            sops: string | null;
            induction: string | null;
            sump: string | null;
        },
        form: {
            name: '',
            email: '',
            phone: '',
            street_address: '',
            suburb: '',
            state: 'NSW',
            postcode: '',
            abn: '',
            google_place_id: '',
            latitude: null as number | null,
            longitude: null as number | null,
            auto_publish_worker_requests: false,
            about: '',
            default_rate_type: '' as '' | 'FIXED' | 'FLEXIBLE' | 'PHARMACIST_PROVIDED',
            default_fixed_rate: '',
            rate_weekday: '',
            rate_saturday: '',
            rate_sunday: '',
            rate_public_holiday: '',
            rate_early_morning: '',
            rate_late_night: '',
            weekdays_start: '',
            weekdays_end: '',
            monday_start: '',
            monday_end: '',
            monday_closed: false,
            tuesday_start: '',
            tuesday_end: '',
            tuesday_closed: false,
            wednesday_start: '',
            wednesday_end: '',
            wednesday_closed: false,
            thursday_start: '',
            thursday_end: '',
            thursday_closed: false,
            friday_start: '',
            friday_end: '',
            friday_closed: false,
            saturdays_start: '',
            saturdays_end: '',
            saturdays_closed: false,
            sundays_start: '',
            sundays_end: '',
            sundays_closed: false,
            public_holidays_start: '',
            public_holidays_end: '',
            public_holidays_closed: false,
        },
        rolesNeeded: [] as string[],
        software: [] as string[],
        pharmacyProfile: { services: [] as string[], weekday: '', weekend: '' },
        proprietor: emptyProprietorInput(),
    });
    const [proprietor, setProprietor] = useState(emptyProprietorInput);
    const [proprietorStatus, setProprietorStatus] = useState<PharmacyProprietorStatus | null>(null);
    const [loading, setLoading] = useState(mode === 'edit');
    const [editRead, setEditRead] = useState<'ready' | 'retry' | 'unavailable' | 'sign-in' | null>(null);
    const [editAttempt, setEditAttempt] = useState(0);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const [currentPharmacyId, setCurrentPharmacyId] = useState<string | null>(initialPharmacyId);
    const [activeTab, setActiveTab] = useState(0); // 0 to 6
    const lastTabIndex = TABS.length - 1;

    // Form State
    const [form, setForm] = useState({
        name: '',
        email: '',
        phone: '',
        street_address: '',
        suburb: '',
        state: 'NSW',
        postcode: '',
        abn: '',
        google_place_id: '',
        latitude: null as number | null,
        longitude: null as number | null,
        auto_publish_worker_requests: false,
        about: '',
        // Rate
        default_rate_type: '' as '' | 'FIXED' | 'FLEXIBLE' | 'PHARMACIST_PROVIDED',
        default_fixed_rate: '',
        rate_weekday: '',
        rate_saturday: '',
        rate_sunday: '',
        rate_public_holiday: '',
        rate_early_morning: '',
        rate_late_night: '',
        // Hours
        weekdays_start: '', weekdays_end: '',
        monday_start: '', monday_end: '',
        monday_closed: false,
        tuesday_start: '', tuesday_end: '',
        tuesday_closed: false,
        wednesday_start: '', wednesday_end: '',
        wednesday_closed: false,
        thursday_start: '', thursday_end: '',
        thursday_closed: false,
        friday_start: '', friday_end: '',
        friday_closed: false,
        saturdays_start: '', saturdays_end: '',
        saturdays_closed: false,
        sundays_start: '', sundays_end: '',
        sundays_closed: false,
        public_holidays_start: '', public_holidays_end: '',
        public_holidays_closed: false,
    });

    // Lists logic
    const [employmentTypes, setEmploymentTypes] = useState<string[]>([]);
    const [rolesNeeded, setRolesNeeded] = useState<string[]>([]);
    const [software, setSoftware] = useState<string[]>([]);
    const [pharmacyProfile, setPharmacyProfile] = useState({ services: [] as string[], weekday: '', weekend: '' });

    // Files
    const [files, setFiles] = useState<{
        approval: any;
        sops: any;
        induction: any;
        sump: any;
    }>({ approval: null, sops: null, induction: null, sump: null });

    // Existing files (URLs)
    const [existingFiles, setExistingFiles] = useState<{
        approval: string | null;
        sops: string | null;
        induction: string | null;
        sump: string | null;
    }>({ approval: null, sops: null, induction: null, sump: null });

    // UI Menus
    const [rateMenuVisible, setRateMenuVisible] = useState(false);
    const [stateMenuVisible, setStateMenuVisible] = useState(false);
    const [activeTimeField, setActiveTimeField] = useState<null | { key: string; label: string }>(null);
    const [abnLocked, setAbnLocked] = useState(false);
    const [abnEntityName, setAbnEntityName] = useState<string | null>(null);
    const [abnEntityType, setAbnEntityType] = useState<string | null>(null);
    const [abnStatus, setAbnStatus] = useState<string | null>(null);
    const [abnGstRegistered, setAbnGstRegistered] = useState<boolean | null>(null);
    const [abnGstFrom, setAbnGstFrom] = useState<string | null>(null);
    const [abnGstTo, setAbnGstTo] = useState<string | null>(null);
    const [abnLastChecked, setAbnLastChecked] = useState<string | null>(null);
    const [abnVerificationNote, setAbnVerificationNote] = useState<string | null>(null);
    const [checkingABN, setCheckingABN] = useState(false);
    const [abnConfirmedLocal, setAbnConfirmedLocal] = useState(false);
    const resetToSavedState = async () => {
        const initial = initialStateRef.current;
        setForm(initial.form);
        setEmploymentTypes(initial.employmentTypes);
        setRolesNeeded(initial.rolesNeeded);
        setSoftware(initial.software);
        setPharmacyProfile(initial.pharmacyProfile);
        setProprietor(initial.proprietor);
        setExistingFiles(initial.existingFiles);
        setFiles({ approval: null, sops: null, induction: null, sump: null });
        unsaved.markClean({
            employmentTypes: initial.employmentTypes,
            files: { approval: null, sops: null, induction: null, sump: null },
            form: initial.form,
            rolesNeeded: initial.rolesNeeded,
            software: initial.software,
            pharmacyProfile: initial.pharmacyProfile,
            proprietor: initial.proprietor,
        });
    };
    const unsaved = useUnsavedChangesGuard(
        { form, employmentTypes, rolesNeeded, software, pharmacyProfile, proprietor, files },
        { enabled: !loading && (mode === 'create' || editRead === 'ready'), onDiscard: resetToSavedState, saving }
    );

    const applyAbnMeta = (data?: any) => {
        setAbnEntityName(data?.abn_entity_name ?? null);
        setAbnEntityType(data?.abn_entity_type ?? null);
        setAbnStatus(data?.abn_status ?? null);
        setAbnGstRegistered(data?.abn_gst_registered ?? null);
        setAbnGstFrom(data?.abn_gst_from ?? null);
        setAbnGstTo(data?.abn_gst_to ?? null);
        setAbnLastChecked(data?.abn_last_checked ?? null);
        setAbnVerificationNote(data?.abn_verification_note ?? null);
        setAbnLocked(Boolean(data?.abn_verified && data?.abn_entity_confirmed));
        setAbnConfirmedLocal(Boolean(data?.abn_entity_confirmed));
    };

    const abnDigits = form.abn.replace(/\D/g, '');
    const abnInvalid = abnDigits.length > 0 && abnDigits.length !== 11;
    const abnIsLocked = abnLocked || abnConfirmedLocal;

    const [bookingDates, setBookingDates] = useState<string[]>([]);
    useEffect(() => {
        let current = true;
        const generation = getSessionGeneration();
        setBookingDates([]);
        if (mode === 'edit' && pharmacyId && editRead === 'ready') {
            void getPharmacyBookingImpact(pharmacyId).then(({ bookings }) => {
                if (current && generation === getSessionGeneration()) setBookingDates([...new Set(bookings.map(booking => booking.date))]);
            }).catch(() => undefined);
        }
        return () => { current = false; };
    }, [mode, pharmacyId, editRead]);

    // Initial load: never render blank edit controls while authority is unconfirmed.
    useEffect(() => {
        if (mode !== 'edit') return;
        if (!pharmacyId) {
            setEditRead('unavailable');
            setLoading(false);
            return;
        }
        const request = new AbortController();
        const generation = getSessionGeneration();
        const current = () => !request.signal.aborted && generation === getSessionGeneration();
        setLoading(true);
        setEditRead(null);
        (async () => {
            try {
                const data = (await getPharmacyById(pharmacyId, request.signal)) as any;
                if (!current()) return;
                if (!data || String(data.id) !== pharmacyId || typeof data.name !== 'string' ||
                    typeof data.can_edit !== 'boolean') {
                    setEditRead('retry');
                    return;
                }
                if (data.can_edit !== true) {
                    setEditRead('unavailable');
                    return;
                }

                const nextForm = {
                    name: data.name || '',
                    email: data.email || '',
                    phone: data.phone || '',
                    street_address: data.street_address || '',
                    suburb: data.suburb || '',
                    state: data.state || 'NSW',
                    postcode: String(data.postcode || ''),
                    abn: data.abn || '',
                    google_place_id: data.google_place_id || '',
                    latitude: data.latitude || null,
                    longitude: data.longitude || null,
                    auto_publish_worker_requests: data.auto_publish_worker_requests || false,
                    about: data.about || '',
                    default_rate_type: data.default_rate_type || '',
                    default_fixed_rate: String(data.default_fixed_rate || ''),
                    rate_weekday: String(data.rate_weekday || ''),
                    rate_saturday: String(data.rate_saturday || ''),
                    rate_sunday: String(data.rate_sunday || ''),
                    rate_public_holiday: String(data.rate_public_holiday || ''),
                    rate_early_morning: String(data.rate_early_morning || ''),
                    rate_late_night: String(data.rate_late_night || ''),
                    weekdays_start: data.weekdays_start || data.monday_start || '',
                    weekdays_end: data.weekdays_end || data.monday_end || '',
                    monday_start: data.monday_start || data.weekdays_start || '',
                    monday_end: data.monday_end || data.weekdays_end || '',
                    monday_closed: Boolean(data.monday_closed),
                    tuesday_start: data.tuesday_start || data.weekdays_start || '',
                    tuesday_end: data.tuesday_end || data.weekdays_end || '',
                    tuesday_closed: Boolean(data.tuesday_closed),
                    wednesday_start: data.wednesday_start || data.weekdays_start || '',
                    wednesday_end: data.wednesday_end || data.weekdays_end || '',
                    wednesday_closed: Boolean(data.wednesday_closed),
                    thursday_start: data.thursday_start || data.weekdays_start || '',
                    thursday_end: data.thursday_end || data.weekdays_end || '',
                    thursday_closed: Boolean(data.thursday_closed),
                    friday_start: data.friday_start || data.weekdays_start || '',
                    friday_end: data.friday_end || data.weekdays_end || '',
                    friday_closed: Boolean(data.friday_closed),
                    saturdays_start: data.saturdays_start || '',
                    saturdays_end: data.saturdays_end || '',
                    saturdays_closed: Boolean(data.saturdays_closed),
                    sundays_start: data.sundays_start || '',
                    sundays_end: data.sundays_end || '',
                    sundays_closed: Boolean(data.sundays_closed),
                    public_holidays_start: data.public_holidays_start || '',
                    public_holidays_end: data.public_holidays_end || '',
                    public_holidays_closed: Boolean(data.public_holidays_closed),
                };

                const nextEmploymentTypes = data.employment_types || [];
                const nextRolesNeeded = data.roles_needed || [];
                const nextExistingFiles = {
                    approval: data.methadone_s8_protocols || null,
                    sops: data.sops || null,
                    induction: data.induction_guides || null,
                    sump: data.qld_sump_docs || null,
                };

                const nextProprietor = proprietorInput(data.proprietor);
                setProprietor(nextProprietor);
                setProprietorStatus(data.proprietor || null);
                setForm(nextForm);
                applyAbnMeta(data);
                setEmploymentTypes(nextEmploymentTypes);
                setRolesNeeded(nextRolesNeeded);
                setSoftware(data.software || []);
                const nextProfile = { services: data.services || [], weekday: data.script_volume_weekday ?? data.scriptVolumeWeekday ?? '', weekend: data.script_volume_weekend ?? data.scriptVolumeWeekend ?? '' };
                setPharmacyProfile(nextProfile);
                setExistingFiles(nextExistingFiles);
                initialStateRef.current = {
                    employmentTypes: nextEmploymentTypes,
                    existingFiles: nextExistingFiles,
                    form: nextForm,
                    rolesNeeded: nextRolesNeeded,
                    software: data.software || [],
                    pharmacyProfile: nextProfile,
                    proprietor: nextProprietor,
                };
                unsaved.markClean({
                    form: nextForm,
                    employmentTypes: nextEmploymentTypes,
                    rolesNeeded: nextRolesNeeded,
                    software: data.software || [],
                    pharmacyProfile: nextProfile,
                    proprietor: nextProprietor,
                    files: { approval: null, sops: null, induction: null, sump: null },
                });

                setEditRead('ready');
            } catch (err: unknown) {
                if (!current()) return;
                const status = err && typeof err === 'object' && 'status' in err ? err.status : undefined;
                setEditRead(status === 401 ? 'sign-in' : [403, 404, 410].some(code => code === status) ? 'unavailable' : 'retry');
            } finally {
                if (current()) setLoading(false);
            }
        })();
        return () => request.abort();
    }, [mode, pharmacyId, editAttempt]);

    useEffect(() => {
        if (mode !== 'create') return;
        initialStateRef.current = {
            employmentTypes,
            existingFiles,
            form,
            rolesNeeded,
            software,
            pharmacyProfile,
            proprietor,
        };
        applyAbnMeta(null);
        unsaved.markClean({ form, employmentTypes, rolesNeeded, software, pharmacyProfile, proprietor, files });
    }, []);

    const handlePickFile = async (key: keyof typeof files) => {
        try {
            const res = await DocumentPicker.getDocumentAsync({
                type: '*/*',
                copyToCacheDirectory: true,
            });

            if (!res.canceled && res.assets && res.assets.length > 0) {
                const asset = res.assets[0];
                setFiles(prev => ({ ...prev, [key]: asset }));
            }
        } catch (e) {
            if (__DEV__) {
                console.log('File picker error', e);
            }
        }
    };

    const handlePlaceSelected = (place: {
        address: string;
        name?: string;
        place_id?: string;
        street_address: string;
        suburb: string;
        state: string;
        postcode: string;
        latitude?: number;
        longitude?: number;
    }) => {
        setForm(prev => ({
            ...prev,
            name: prev.name ? prev.name : (place.name || prev.name),
            google_place_id: place.place_id || prev.google_place_id,
            street_address: place.street_address || prev.street_address,
            suburb: place.suburb || prev.suburb,
            state: place.state || prev.state,
            postcode: place.postcode || prev.postcode,
            latitude: place.latitude ?? prev.latitude,
            longitude: place.longitude ?? prev.longitude,
        }));
    };

    const handleClearPlace = () => {
        setForm(prev => ({
            ...prev,
            google_place_id: '',
            street_address: '',
            suburb: '',
            state: 'NSW',
            postcode: '',
            latitude: null,
            longitude: null,
        }));
    };

    const toggleList = (list: string[], setList: (l: string[]) => void, item: string) => {
        if (list.includes(item)) {
            setList(list.filter(i => i !== item));
        } else {
            setList([...list, item]);
        }
    };

    const canCreateDraft = Boolean(form.name && form.street_address && form.suburb && form.state && form.postcode)
        && !proprietorInputError(proprietor)
        && form.abn.replace(/\D/g, '').length === 11;
    const validate = () => {
        const proprietorError = proprietorInputError(proprietor);
        const nominationChanged = proprietorInputChanged(proprietor, proprietorStatus);
        if (proprietorError || (nominationChanged && (!form.email.trim() || !form.phone.trim()))) {
            setError(proprietorError || 'Enter the pharmacy email and business phone.');
            setActiveTab(0); return false;
        }
        if (!form.name || !form.street_address || !form.suburb || !form.state || !form.postcode) {
            setError('Please fill in all required fields (Name, Address, Suburb, State, Postcode).');
            setActiveTab(0); // Jump to General
            return false;
        }
        if (!form.abn) {
            setError('ABN is required.');
            setActiveTab(1); // Jump to Approval
            return false;
        }
        const abnDigits = form.abn.replace(/\D/g, '');
        if (abnDigits.length !== 11) {
            setError('ABN must be exactly 11 digits.');
            setActiveTab(1);
            return false;
        }
        return true;
    };

    const buildPharmacyPayload = ({ submittedForVerification = false }: { submittedForVerification?: boolean } = {}) => {
        const payload: Record<string, any> = {};
        Object.entries(form).forEach(([k, v]) => {
            if (v === null || v === undefined) return;
            if (typeof v === 'string' && v.trim() === '') return;
            if (k === 'abn' && typeof v === 'string') {
                payload[k] = v.replace(/\D/g, '');
                return;
            }
            if (k === 'latitude' && typeof v === 'number') {
                payload[k] = normalizeCoord(v);
                return;
            }
            if (k === 'longitude' && typeof v === 'number') {
                payload[k] = normalizeCoord(v);
                return;
            }
            payload[k] = v;
        });
        if (proprietorInputChanged(proprietor, proprietorStatus)) payload.proprietor_details = proprietor;
        payload.employment_types = employmentTypes;
        payload.roles_needed = rolesNeeded;
        payload.software = software;
        payload.services = pharmacyProfile.services;
        payload.script_volume_weekday = pharmacyProfile.weekday;
        payload.script_volume_weekend = pharmacyProfile.weekend;
        if (submittedForVerification) {
            payload.submitted_for_verification = true;
        }
        if (abnConfirmedLocal) {
            payload.abn_entity_confirmed = true;
            payload.submitted_for_verification = true;
        }
        return payload;
    };

    const checkABN = async () => {
        if (!form.name || !form.street_address || !form.suburb || !form.state || !form.postcode) {
            setError('Enter the pharmacy basic details first so the ABN check can run during onboarding.');
            setActiveTab(0);
            return;
        }
        if (abnDigits.length !== 11) {
            setError('ABN must be exactly 11 digits.');
            setActiveTab(1);
            return;
        }
        setCheckingABN(true);
        setError('');
        try {
            const res = await lookupPharmacyAbn({ abn: abnDigits });
            setAbnConfirmedLocal(false);
            setForm((prev) => ({ ...prev, abn: res?.abn || prev.abn }));
            applyAbnMeta(res);
        } catch (err: any) {
            const apiMessage = formatApiError(err?.response?.data);
            setError(apiMessage || err?.message || 'ABN check failed');
        } finally {
            setCheckingABN(false);
        }
    };

    const confirmABN = async () => {
        if (!abnEntityName) {
            setError('Run the ABN check first, then confirm the ABN details.');
            return;
        }
        if (!currentPharmacyId) {
            setAbnConfirmedLocal(true);
            return;
        }
        setSaving(true);
        setError('');
        try {
            const res = await updatePharmacy(currentPharmacyId, {
                abn: abnDigits,
                submitted_for_verification: true,
                abn_entity_confirmed: true,
            } as any);
            setForm((prev) => ({ ...prev, abn: res?.abn || prev.abn }));
            applyAbnMeta(res);
        } catch (err: any) {
            const apiMessage = formatApiError(err?.response?.data);
            setError(apiMessage || err?.message || 'ABN confirmation failed');
        } finally {
            setSaving(false);
        }
    };

    const hasDraftContent = useMemo(() => {
        if (employmentTypes.length > 0 || rolesNeeded.length > 0) return true;
        if (files.approval || files.sops || files.induction || files.sump) return true;
        return Object.entries(form).some(([key, value]) => {
            if (typeof value === 'boolean') return value;
            if (typeof value === 'number') return value !== 0;
            if (typeof value !== 'string') return value != null;
            const trimmed = value.trim();
            if (!trimmed) return false;
            if (key === 'state') return trimmed !== 'NSW';
            return true;
        });
    }, [employmentTypes, files, form, rolesNeeded]);

    // When write succeeds but GET fails, preserve the accepted write and
    // reconcile it by ID instead of resubmitting a second multipart POST.
    const pendingReadbackRef = useRef<{
        id: string;
        afterSave?: () => void;
        submitted: Record<string, unknown>;
        uploadedFields: Array<'methadone_s8_protocols' | 'sops' | 'induction_guides' | 'qld_sump_docs'>;
        previousDocumentUrls: {
            methadone_s8_protocols: string | null;
            sops: string | null;
            induction_guides: string | null;
            qld_sump_docs: string | null;
        };
    } | null>(null);
    const [verificationPending, setVerificationPending] = useState(false);
    const createIdempotencyKeyRef = useRef<string | null>(null);
    const pathname = usePathname();

    const persistPharmacy = async ({ afterSave }: { afterSave?: () => void } = {}) => {
        if (saving || (mode === 'edit' && editRead !== 'ready')) return false;
        if (!pendingReadbackRef.current && !validate()) return false;
        setSaving(true);
        setError('');

        try {
            const payload = pendingReadbackRef.current?.submitted ?? buildPharmacyPayload();

            const hasFiles = Boolean(files.approval || files.sops || files.induction || files.sump);
            const targetPharmacyId = currentPharmacyId ?? (mode === 'edit' ? pharmacyId ?? null : null);
            let persistedPharmacyId = targetPharmacyId ? String(targetPharmacyId) : null;
            if (!targetPharmacyId) createIdempotencyKeyRef.current ??= idempotencyKey();

            if (pendingReadbackRef.current) {
                persistedPharmacyId = pendingReadbackRef.current.id;
            } else if (hasFiles) {
                const formData = new FormData();
                // Encode Django JSON-list fields as one JSON array, matching the web client.
                appendPharmacyFormFields(formData, payload);

                // Files
                if (files.approval) formData.append('methadone_s8_protocols', { uri: files.approval.uri, name: files.approval.name, type: files.approval.mimeType ?? 'application/pdf' } as any);
                if (files.sops) formData.append('sops', { uri: files.sops.uri, name: files.sops.name, type: files.sops.mimeType ?? 'application/pdf' } as any);
                if (files.induction) formData.append('induction_guides', { uri: files.induction.uri, name: files.induction.name, type: files.induction.mimeType ?? 'application/pdf' } as any);
                if (files.sump) formData.append('qld_sump_docs', { uri: files.sump.uri, name: files.sump.name, type: files.sump.mimeType ?? 'application/pdf' } as any);

                if (targetPharmacyId) {
                    await updatePharmacy(targetPharmacyId, formData as any);
                } else {
                    const created = await createPharmacy(formData as any, createIdempotencyKeyRef.current!);
                    if (created?.id != null) {
                        createIdempotencyKeyRef.current = null;
                        persistedPharmacyId = String(created.id);
                        setCurrentPharmacyId(persistedPharmacyId);
                    }
                }
            } else {
                if (targetPharmacyId) {
                    await updatePharmacy(targetPharmacyId, payload as any);
                } else {
                    const created = await createPharmacy(payload as any, createIdempotencyKeyRef.current!);
                    if (created?.id != null) {
                        createIdempotencyKeyRef.current = null;
                        persistedPharmacyId = String(created.id);
                        setCurrentPharmacyId(persistedPharmacyId);
                    }
                }
            }

            if (!persistedPharmacyId) throw new Error('Pharmacy save did not return an ID.');
            const originalAfterSave = pendingReadbackRef.current?.afterSave ?? afterSave;
            pendingReadbackRef.current = {
                id: persistedPharmacyId,
                afterSave: originalAfterSave,
                submitted: payload,
                uploadedFields: [
                    ...(files.approval ? ['methadone_s8_protocols'] as const : []),
                    ...(files.sops ? ['sops'] as const : []),
                    ...(files.induction ? ['induction_guides'] as const : []),
                    ...(files.sump ? ['qld_sump_docs'] as const : []),
                ],
                previousDocumentUrls: {
                    methadone_s8_protocols: existingFiles.approval,
                    sops: existingFiles.sops,
                    induction_guides: existingFiles.induction,
                    qld_sump_docs: existingFiles.sump,
                },
            };
            setVerificationPending(true);
            // Do not announce success until the saved object is readable.
            // A server-accepted multipart request can still fail persistence or
            // return a different stored document reference after validation.
            const persisted = (await getPharmacyById(persistedPharmacyId)) as any;
            if (!persisted || String(persisted.id) !== persistedPharmacyId) {
                throw new Error('Saved pharmacy could not be verified. Refresh before retrying.');
            }
            verifyPharmacyWriteReadback(persisted, pendingReadbackRef.current ? {
                persistedId: pendingReadbackRef.current.id,
                submitted: pendingReadbackRef.current.submitted,
                uploadedFields: pendingReadbackRef.current.uploadedFields,
                previousDocumentUrls: pendingReadbackRef.current.previousDocumentUrls,
                skillsRegistry: registry as SkillsRegistry,
            } : {
                persistedId: persistedPharmacyId,
                submitted: payload,
                uploadedFields: [
                    ...(files.approval ? ['methadone_s8_protocols'] as const : []),
                    ...(files.sops ? ['sops'] as const : []),
                    ...(files.induction ? ['induction_guides'] as const : []),
                    ...(files.sump ? ['qld_sump_docs'] as const : []),
                ],
                previousDocumentUrls: {
                    methadone_s8_protocols: existingFiles.approval,
                    sops: existingFiles.sops,
                    induction_guides: existingFiles.induction,
                    qld_sump_docs: existingFiles.sump,
                },
                skillsRegistry: registry as SkillsRegistry,
            });
            const acceptedAfterSave = pendingReadbackRef.current?.afterSave ?? afterSave;
            pendingReadbackRef.current = null;
            setVerificationPending(false);
            const verifiedFiles = {
                approval: persisted.methadone_s8_protocols ?? null,
                sops: persisted.sops ?? null,
                induction: persisted.induction_guides ?? null,
                sump: persisted.qld_sump_docs ?? null,
            };
            const acceptedProprietor = proprietorInput(persisted.proprietor);
            setProprietor(acceptedProprietor);
            setProprietorStatus(persisted.proprietor || null);
            setExistingFiles(verifiedFiles);
            setFiles({ approval: null, sops: null, induction: null, sump: null });
            unsaved.markClean({
                form,
                employmentTypes,
                rolesNeeded,
                software,
                pharmacyProfile,
                proprietor: acceptedProprietor,
                files: { approval: null, sops: null, induction: null, sump: null },
            });
            initialStateRef.current = {
                employmentTypes,
                existingFiles: verifiedFiles,
                form,
                rolesNeeded,
                software,
                pharmacyProfile,
                proprietor: acceptedProprietor,
            };
            if (acceptedAfterSave) await acceptedAfterSave();
            else if (onSuccess) onSuccess();
            else router.back();
            return true;

        } catch (err: any) {
            const conflictId = err instanceof ApiError && err.status === 409
                ? (err.payload as { pharmacy_id?: number } | null)?.pharmacy_id : null;
            if (mode === 'create' && conflictId != null) {
                // Key kept: the edit route replaces this form; until then a retry must replay this 409, never create.
                // The alert, not inline text, survives the navigation to the saved pharmacy below.
                Alert.alert('Pharmacy already saved', 'This pharmacy was already saved earlier with different details. Re-apply your changes in the saved pharmacy.');
                // Owner setup (/setup/owner/...) has no edit route of its own; use the role's.
                const rolePath = pathname.replace(/^\/setup/, '').split('/')[1];
                // The guard blocks leaving mid-save; this replace is the save's own outcome.
                unsaved.markClean();
                router.replace(`/${rolePath}/pharmacies/${conflictId}/edit` as any);
                return false;
            }
            const apiMessage = formatApiError(err?.response?.data);
            const detail = apiMessage || err?.message;
            setError(pendingReadbackRef.current
                ? 'The pharmacy was saved, but confirmation could not be completed. Select Verify Saved Pharmacy to retry without submitting another write.'
                // No response: the create may have landed; the kept key makes a retry safe.
                : createIdempotencyKeyRef.current && !(err instanceof ApiError)
                    ? "We couldn't confirm the pharmacy was saved. Press Save again — it won't create a duplicate."
                    : (detail || 'Save failed'));
            console.error(err);
            return false;
        } finally {
            setSaving(false);
        }
    };

    const handleSave = async () => {
        await persistPharmacy();
    };
    const handleVerifySaved = async () => {
        if (pendingReadbackRef.current) await persistPharmacy();
    };

    const handleApplyToWeekdays = () => {
        const { weekdays_start, weekdays_end } = form;
        if (weekdays_start && weekdays_end) {
            setForm(prev => ({
                ...prev,
                monday_start: weekdays_start,
                monday_end: weekdays_end,
                monday_closed: false,
                tuesday_start: weekdays_start,
                tuesday_end: weekdays_end,
                tuesday_closed: false,
                wednesday_start: weekdays_start,
                wednesday_end: weekdays_end,
                wednesday_closed: false,
                thursday_start: weekdays_start,
                thursday_end: weekdays_end,
                thursday_closed: false,
                friday_start: weekdays_start,
                friday_end: weekdays_end,
                friday_closed: false,
                saturdays_start: weekdays_start,
                saturdays_end: weekdays_end,
                saturdays_closed: false,
                sundays_start: weekdays_start,
                sundays_end: weekdays_end,
                sundays_closed: false,
                public_holidays_start: weekdays_start,
                public_holidays_end: weekdays_end,
                public_holidays_closed: false,
            }));
        }
    };

    const handleContinueLater = async () => {
        // Like web: a draft too incomplete to save is not saved; the unsaved-changes prompt tells the owner.
        if (!hasDraftContent || (mode === 'create' && !canCreateDraft)) {
            if (onContinueLater) await onContinueLater();
            else if (onCancel) onCancel();
            else router.back();
            return;
        }
        await persistPharmacy({
            afterSave: async () => {
                if (onContinueLater) await onContinueLater();
                else if (onCancel) onCancel();
                else router.back();
            },
        });
    };

    const handleNext = () => {
        setActiveTab((prev) => Math.min(prev + 1, lastTabIndex));
    };

    const title = useMemo(() => (mode === 'edit' ? 'Edit Pharmacy' : 'Add Pharmacy'), [mode]);
    const backToPharmacies = onBackToPharmacies ?? onCancel;
    const retryEdit = () => {
        setLoading(true);
        setEditRead(null);
        setEditAttempt(attempt => attempt + 1);
    };

    return (
        <SafeAreaView style={styles.container} edges={['left', 'right']}>
            <KeyboardAvoidingView
                style={{ flex: 1 }}
                behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
                keyboardVerticalOffset={Platform.OS === 'ios' ? 64 : 0}
            >
                {showSetupHero ? (
                    <LinearGradient
                        colors={['#143EEA', '#2429B8', '#8B1CF6', '#D20DAE']}
                        locations={[0, 0.45, 0.72, 1]}
                        start={{ x: 0, y: 0.1 }}
                        end={{ x: 1, y: 1 }}
                        style={styles.hero}
                    >
                        <View style={styles.heroOrbLg} />
                        <View style={styles.heroOrbMd} />
                        <View style={styles.heroOrbSm} />
                        <View style={styles.heroStripe} />
                        <View style={styles.heroContent}>
                            <View style={styles.heroTextBlock}>
                                <View style={styles.heroBadge}>
                                    <Text style={styles.heroBadgeText}>Pharmacy setup</Text>
                                </View>
                                <Text style={[styles.heroTitle, compactSetupHero && styles.heroTitleCompact]}>Add your pharmacy</Text>
                                <Text style={styles.heroSubtitle}>
                                    Create the first pharmacy in your workspace. Add location, documents, staffing and hours now, then finish the rest later.
                                </Text>
                                {/* <View style={styles.heroChipRow}>
                                    <View style={styles.heroChipPrimary}>
                                        <Text style={styles.heroChipPrimaryText}>Basic details first</Text>
                                    </View>
                                    <View style={styles.heroChipSecondary}>
                                        <Text style={styles.heroChipSecondaryText}>7 sections to complete</Text>
                                    </View>
                                </View> */}
                            </View>
                            {/* <View style={styles.heroSummaryCard}>
                                <Text style={styles.heroSummaryLabel}>Setup flow</Text>
                                <Text style={styles.heroSummaryValue}>7</Text>
                                <Text style={styles.heroSummaryTitle}>sections to complete</Text>
                                <Text style={styles.heroSummaryText}>
                                    Basic, regulatory, docs, employment, hours, rate and about.
                                </Text>
                            </View> */}
                        </View>
                    </LinearGradient>
                ) : (
                    <View style={styles.header}>
                        <Text style={styles.title}>{title}</Text>
                    </View>
                )}

                {loading ? (
                    <View style={styles.centered}>
                        <ActivityIndicator size="large" color={surfaceTokens.primary} />
                        <Text>{mode === 'edit' ? 'Loading pharmacy…' : 'Loading…'}</Text>
                    </View>
                ) : mode === 'edit' && editRead !== 'ready' ? (
                    <ScrollView contentContainerStyle={styles.content}>
                        <ContentState
                            kind={editRead === 'retry' ? 'error' : 'forbidden'}
                            title={editRead === 'retry' ? 'Could not load this pharmacy' : editRead === 'sign-in' ? 'Sign in to edit this pharmacy' : 'Pharmacy cannot be edited'}
                            description={editRead === 'retry' ? 'Try again to open the saved pharmacy details. Nothing has changed.' :
                                editRead === 'sign-in' ? 'Sign in again to open the saved pharmacy details.' : 'Choose a pharmacy you can edit.'}
                            actionLabel={editRead === 'retry' ? 'Try again' : editRead === 'sign-in' ? 'Sign in' : 'Back to pharmacies'}
                            onAction={editRead === 'retry' ? retryEdit : editRead === 'sign-in' ? onEditSignIn : backToPharmacies}
                            secondaryAction={editRead === 'retry' && backToPharmacies ? { label: 'Back to pharmacies', onAction: backToPharmacies } : undefined}
                        />
                    </ScrollView>
                ) : (
                    <ScrollView
                        contentContainerStyle={[styles.content, { paddingBottom: 50 }]}
                        keyboardShouldPersistTaps="always"
                        nestedScrollEnabled={true}
                        keyboardDismissMode="none"
                    >
                        <SegmentTabs
                            tabs={TABS.map((item, index) => ({ value: String(index), label: item.label }))}
                            value={String(activeTab)}
                            onChange={(value) => setActiveTab(Number(value))}
                            label="Pharmacy sections"
                            idPrefix="pharmacy-form-sections"
                            mobileWrap
                        />
                        {error ? <Text style={styles.error}>{error}</Text> : null}
                        {bookingDates.length > 0 ? (
                            <Text accessibilityLiveRegion="polite" variant="bodyMedium">
                                Changes to the address or opening hours will notify booked workers for {bookingDates.join(', ')}. Their agreed shift location and hours stay the same.
                            </Text>
                        ) : null}

                        {/* Django may have saved data before readback fails.
                            Disable editing until GET-only reconciliation finishes;
                            otherwise new draft edits could be falsely marked saved. */}
                        <View pointerEvents={saving || verificationPending ? 'none' : 'auto'}>
                        <Surface {...tabPanelProps("pharmacy-form-sections", String(activeTab))} style={styles.card} elevation={1}>
                            {/* TAB 0: GENERAL */}
                            {activeTab === 0 && (
                                <>
                                    {!form.google_place_id ? (
                                        <GooglePlacesInput
                                            label="Search Address *"
                                            value={form.street_address}
                                            onPlaceSelected={handlePlaceSelected}
                                            error={!form.street_address && error ? 'Required' : undefined}
                                        />
                                    ) : (
                                        <>
                                            <Button
                                                mode="outlined"
                                                icon="refresh"
                                                onPress={handleClearPlace}
                                                style={styles.mb}
                                                textColor={surfaceTokens.primary}
                                            >
                                                Clear & Search Again
                                            </Button>

                                            <TextInput
                                                label="Street Address *"
                                                value={form.street_address}
                                                onChangeText={(v) => setForm(p => ({ ...p, street_address: v }))}
                                                mode="outlined"
                                                style={styles.input}
                                            />

                                            <TextInput
                                                label="Suburb *"
                                                value={form.suburb}
                                                onChangeText={(v) => setForm(p => ({ ...p, suburb: v }))}
                                                mode="outlined"
                                                style={styles.input}
                                            />

                                            <Text style={styles.label}>State *</Text>
                                            <Menu
                                                visible={stateMenuVisible}
                                                onDismiss={() => setStateMenuVisible(false)}
                                                anchor={
                                                    <Button
                                                        mode="outlined"
                                                        onPress={() => setStateMenuVisible(true)}
                                                        style={[styles.input, { alignItems: 'flex-start' }]}
                                                        contentStyle={{ justifyContent: 'flex-start' }}
                                                    >
                                                        {form.state || 'Select State'}
                                                    </Button>
                                                }
                                            >
                                                {STATES.map(s => (
                                                    <Menu.Item
                                                        key={s}
                                                        onPress={() => { setForm(p => ({ ...p, state: s })); setStateMenuVisible(false); }}
                                                        title={s}
                                                    />
                                                ))}
                                            </Menu>

                                            <TextInput
                                                label="Postcode *"
                                                value={form.postcode}
                                                onChangeText={(v) => setForm(p => ({ ...p, postcode: v }))}
                                                mode="outlined"
                                                style={styles.input}
                                                keyboardType="numeric"
                                            />
                                        </>
                                    )}
                                    <TextInput
                                        label="Pharmacy Name *"
                                        value={form.name}
                                        onChangeText={(v) => setForm(p => ({ ...p, name: v }))}
                                        mode="outlined"
                                        style={styles.input}
                                    />
                                    <TextInput
                                        label="Pharmacy email"
                                        value={form.email}
                                        onChangeText={(v) => setForm(p => ({ ...p, email: v }))}
                                        mode="outlined"
                                        style={styles.input}
                                        keyboardType="email-address"
                                    />
                                    <TextInput label="Pharmacy business phone" value={form.phone} keyboardType="phone-pad" mode="outlined" style={styles.input}
                                        onChangeText={phone => setForm(previous => ({ ...previous, phone }))} />
                                    <ProprietorFields value={proprietor} onChange={setProprietor} disabled={saving} />
                                    {currentPharmacyId && !proprietorInputChanged(proprietor, proprietorStatus) && <ProprietorVerification pharmacyId={currentPharmacyId} />}



                                </>
                            )}

                            {/* TAB 1: APPROVAL */}
                            {activeTab === 1 && (
                                <>
                                    <TextInput
                                        label="ABN *"
                                        value={form.abn}
                                        onChangeText={(v) => setForm(p => ({ ...p, abn: v }))}
                                        mode="outlined"
                                        style={styles.input}
                                        keyboardType="numeric"
                                        disabled={abnIsLocked}
                                    />
                                    {abnIsLocked ? (
                                        <HelperText type="info" visible>
                                            This pharmacy ABN is locked after verification and confirmation.
                                        </HelperText>
                                    ) : (
                                        <HelperText type="error" visible={Boolean(error) && !form.abn}>
                                            ABN is required and must be 11 digits.
                                        </HelperText>
                                    )}
                                    <View style={styles.abnActionsRow}>
                                        <Button
                                            mode="outlined"
                                            onPress={() => void checkABN()}
                                            loading={checkingABN}
                                            disabled={abnIsLocked || abnInvalid || abnDigits.length !== 11 || checkingABN}
                                        >
                                            Check ABN
                                        </Button>
                                        <Chip mode="outlined" style={styles.abnChip}>
                                            {abnIsLocked
                                                ? 'ABN verified'
                                                : (!abnEntityName && abnVerificationNote)
                                                    ? 'ABN invalid/unavailable'
                                                    : (abnEntityName || abnVerificationNote)
                                                        ? 'ABN awaiting confirmation'
                                                        : 'ABN not checked'}
                                        </Chip>
                                    </View>
                                    {/* {!currentPharmacyId ? (
                                        <HelperText type="info" visible>
                                            Checking the ABN does not create a pharmacy record. The real pharmacy will be created when you finish and save the onboarding.
                                        </HelperText>
                                    ) : null} */}
                                    {(checkingABN || abnEntityName || abnEntityType || abnStatus || abnVerificationNote || abnLastChecked || abnGstRegistered !== null) ? (
                                        <Surface style={styles.abnCard} elevation={0}>
                                            <Text style={styles.abnCardTitle}>ABN details (from ABR)</Text>
                                            {checkingABN ? (
                                                <View style={{ alignItems: 'center', paddingVertical: 16 }}>
                                                    <ActivityIndicator size="small" accessibilityLabel="Checking ABN details…" style={styles.abnSpinner} />
                                                </View>
                                            ) : (
                                                <>
                                                    {abnEntityName ? <Text style={styles.abnCardLine}>Entity name: {abnEntityName}</Text> : null}
                                                    {abnEntityType ? <Text style={styles.abnCardLine}>Entity type: {abnEntityType}</Text> : null}
                                                    {abnStatus ? <Text style={styles.abnCardLine}>ABN status: {abnStatus}</Text> : null}
                                                    <Text style={styles.abnCardLine}>
                                                        GST registered (ABR): {abnGstRegistered == null ? '-' : abnGstRegistered ? 'Yes' : 'No'}
                                                        {abnGstRegistered ? ` • From: ${formatDate(abnGstFrom)}${abnGstTo ? ` • To: ${formatDate(abnGstTo)}` : ''}` : ''}
                                                    </Text>
                                                    {abnLastChecked ? <Text style={styles.abnCardLine}>Last checked: {formatDateTime(abnLastChecked)}</Text> : null}
                                                    {abnVerificationNote ? <Text style={styles.abnCardNote}>{abnVerificationNote}</Text> : null}
                                                </>
                                            )}
                                            <Button
                                                mode="contained"
                                                onPress={() => void confirmABN()}
                                                disabled={saving || !abnEntityName || abnIsLocked}
                                                style={styles.abnConfirmButton}
                                            >
                                                {abnIsLocked ? 'Confirmed' : saving ? 'Confirming...' : 'Confirm this ABN'}
                                            </Button>
                                        </Surface>
                                    ) : null}

                                    <Text style={styles.label}>Approval Certificate</Text>
                                    <Button mode="outlined" icon="upload" onPress={() => handlePickFile('approval')} style={{ marginBottom: 8 }}>
                                        {files.approval ? 'File Selected' : 'Upload Certificate'}
                                    </Button>
                                    {files.approval && <Text style={styles.fileText}>{files.approval.name}</Text>}
                                    {existingFiles.approval && !files.approval && (
                                        <Text style={styles.fileText}>Existing: Valid Certificate</Text>
                                    )}
                                </>
                            )}

                            {/* TAB 2: DOCUMENTS */}
                            {activeTab === 2 && (
                                <>
                                    <Text style={styles.label}>SOPs</Text>
                                    <Button mode="outlined" icon="upload" onPress={() => handlePickFile('sops')} style={styles.mb}>
                                        Upload SOPs
                                    </Button>
                                    {files.sops && <Text style={styles.fileText}>{files.sops.name}</Text>}

                                    <Text style={styles.label}>Induction Guides</Text>
                                    <Button mode="outlined" icon="upload" onPress={() => handlePickFile('induction')} style={styles.mb}>
                                        Upload Guides
                                    </Button>
                                    {files.induction && <Text style={styles.fileText}>{files.induction.name}</Text>}

                                    <Text style={styles.label}>S8 / SUMP Docs</Text>
                                    <Button mode="outlined" icon="upload" onPress={() => handlePickFile('sump')} style={styles.mb}>
                                        Upload S8/SUMP
                                    </Button>
                                    {files.sump && <Text style={styles.fileText}>{files.sump.name}</Text>}
                                </>
                            )}

                            {/* TAB 3: STAFFING */}
                            {activeTab === 3 && (
                                <>
                                    <View style={styles.selectionSection}>
                                        <Text style={styles.sectionHeader}>Employment Types</Text>
                                        <Text style={styles.sectionHelper}>Choose the employment arrangements this pharmacy supports.</Text>
                                        <View style={styles.selectionGrid}>
                                            {EMPLOYMENT_TYPES.map(type => {
                                                const checked = employmentTypes.includes(type);
                                                return (
                                                    <TouchableOpacity
                                                        key={type}
                                                        style={[styles.selectionCard, styles.selectionCardGrid, checked && styles.selectionCardActive]}
                                                        onPress={() => toggleList(employmentTypes, setEmploymentTypes, type)}
                                                        activeOpacity={0.85}
                                                    >
                                                        <Checkbox status={checked ? 'checked' : 'unchecked'} onPress={() => toggleList(employmentTypes, setEmploymentTypes, type)} />
                                                        <View style={styles.selectionTextBlock}>
                                                            <Text style={styles.selectionTitle}>{prettifyOptionLabel(type)}</Text>
                                                            <Text style={styles.selectionSubtitle}>Available for this pharmacy</Text>
                                                        </View>
                                                    </TouchableOpacity>
                                                );
                                            })}
                                        </View>
                                    </View>

                                    <View style={styles.selectionSection}>
                                        <Text style={styles.sectionHeader}>Roles Needed</Text>
                                        <Text style={styles.sectionHelper}>Mark the staff profiles this pharmacy expects to hire or assign.</Text>
                                        <View style={styles.selectionGrid}>
                                            {ROLE_OPTIONS.map(role => {
                                                const checked = rolesNeeded.includes(role);
                                                return (
                                                    <TouchableOpacity
                                                        key={role}
                                                        style={[styles.selectionCard, styles.selectionCardGrid, checked && styles.selectionCardActive]}
                                                        onPress={() => toggleList(rolesNeeded, setRolesNeeded, role)}
                                                        activeOpacity={0.85}
                                                    >
                                                        <Checkbox status={checked ? 'checked' : 'unchecked'} onPress={() => toggleList(rolesNeeded, setRolesNeeded, role)} />
                                                        <View style={styles.selectionTextBlock}>
                                                            <Text style={styles.selectionTitle}>{prettifyOptionLabel(role)}</Text>
                                                        </View>
                                                    </TouchableOpacity>
                                                );
                                            })}
                                        </View>
                                    </View>

                                    <PharmacySoftwareFields value={software} onChange={setSoftware} />
                                    <PharmacyProfileFields services={pharmacyProfile.services} weekday={pharmacyProfile.weekday} weekend={pharmacyProfile.weekend}
                                      onServicesChange={services => setPharmacyProfile(current => ({ ...current, services }))}
                                      onWeekdayChange={weekday => setPharmacyProfile(current => ({ ...current, weekday }))}
                                      onWeekendChange={weekend => setPharmacyProfile(current => ({ ...current, weekend }))} />
                                </>
                            )}

                            {/* TAB 4: HOURS */}
                            {activeTab === 4 && (
                                <>
                                    <Text style={styles.helperText}>Format: HH:MM (e.g. 09:00, 17:30)</Text>
                                    <View style={styles.weekdayTemplate}>
                                        <HoursRow label="Weekdays" startKey="weekdays_start" endKey="weekdays_end" form={form} setActiveTimeField={setActiveTimeField} />
                                        <Button
                                            mode="text"
                                            onPress={handleApplyToWeekdays}
                                            disabled={!form.weekdays_start || !form.weekdays_end}
                                            style={{ alignSelf: 'flex-end', marginTop: -8 }}
                                            labelStyle={{ fontSize: 12 }}
                                        >
                                            Apply to all
                                        </Button>
                                    </View>
                                    <HoursRow label="Monday" startKey="monday_start" endKey="monday_end" closedKey="monday_closed" form={form} setForm={setForm} setActiveTimeField={setActiveTimeField} />
                                    <HoursRow label="Tuesday" startKey="tuesday_start" endKey="tuesday_end" closedKey="tuesday_closed" form={form} setForm={setForm} setActiveTimeField={setActiveTimeField} />
                                    <HoursRow label="Wednesday" startKey="wednesday_start" endKey="wednesday_end" closedKey="wednesday_closed" form={form} setForm={setForm} setActiveTimeField={setActiveTimeField} />
                                    <HoursRow label="Thursday" startKey="thursday_start" endKey="thursday_end" closedKey="thursday_closed" form={form} setForm={setForm} setActiveTimeField={setActiveTimeField} />
                                    <HoursRow label="Friday" startKey="friday_start" endKey="friday_end" closedKey="friday_closed" form={form} setForm={setForm} setActiveTimeField={setActiveTimeField} />
                                    <HoursRow label="Saturdays" startKey="saturdays_start" endKey="saturdays_end" closedKey="saturdays_closed" form={form} setForm={setForm} setActiveTimeField={setActiveTimeField} />
                                    <HoursRow label="Sundays" startKey="sundays_start" endKey="sundays_end" closedKey="sundays_closed" form={form} setForm={setForm} setActiveTimeField={setActiveTimeField} />
                                    <HoursRow label="Public Holidays" startKey="public_holidays_start" endKey="public_holidays_end" closedKey="public_holidays_closed" form={form} setForm={setForm} setActiveTimeField={setActiveTimeField} />
                                </>
                            )}

                            {/* TAB 5: RATE */}
                            {activeTab === 5 && (
                                <>
                                    <TouchableOpacity
                                        onPress={() => Linking.openURL(GOVERNMENT_AWARD_GUIDE_URL)}
                                        activeOpacity={0.88}
                                        style={styles.rateNotice}
                                    >
                                        <Text style={styles.rateNoticeEyebrow}>Award Guide</Text>
                                        <Text style={styles.rateNoticeTitle}>Staff are paid according to the current government award rate.</Text>
                                        <Text style={styles.rateNoticeText}>The rate details below apply to the locum Pharmacist rates for this pharmacy.</Text>
                                        <Text style={styles.rateNoticeLink}>View Fair Work award guide</Text>
                                        <Text style={styles.rateNoticeMeta}>Published 6 February 2026</Text>
                                    </TouchableOpacity>
                                    <Text style={styles.label}>Default Rate Type</Text>
                                    <Menu
                                        visible={rateMenuVisible}
                                        onDismiss={() => setRateMenuVisible(false)}
                                        anchor={
                                            <Button mode="outlined" onPress={() => setRateMenuVisible(true)} style={styles.mb}>
                                                {RATE_TYPES.find(r => r.value === form.default_rate_type)?.label || 'Select Rate Type'}
                                            </Button>
                                        }
                                    >
                                        {RATE_TYPES.map(type => (
                                            <Menu.Item
                                                key={type.value}
                                                onPress={() => {
                                                    setForm(p => ({ ...p, default_rate_type: type.value as any }));
                                                    setRateMenuVisible(false);
                                                }}
                                                title={type.label}
                                            />
                                        ))}
                                    </Menu>

                                    {form.default_rate_type === 'FIXED' && (
                                        <TextInput
                                            label="Default Fixed Rate (AUD)"
                                            value={form.default_fixed_rate}
                                            onChangeText={v => setForm(p => ({ ...p, default_fixed_rate: v }))}
                                            mode="outlined"
                                            keyboardType="numeric"
                                            placeholder={RATE_MINIMUM_EXAMPLE}
                                            style={styles.input}
                                        />
                                    )}
                                    {form.default_rate_type && form.default_rate_type !== 'PHARMACIST_PROVIDED' && (
                                        <>
                                            <Text style={styles.label}>Base Rates (AUD)</Text>
                                            <TextInput
                                                label="Weekday Rate (AUD)"
                                                value={form.rate_weekday}
                                                onChangeText={v => setForm(p => ({ ...p, rate_weekday: v }))}
                                                mode="outlined"
                                                keyboardType="numeric"
                                                placeholder={RATE_MINIMUM_EXAMPLE}
                                                style={styles.input}
                                            />
                                            <TextInput
                                                label="Saturday Rate (AUD)"
                                                value={form.rate_saturday}
                                                onChangeText={v => setForm(p => ({ ...p, rate_saturday: v }))}
                                                mode="outlined"
                                                keyboardType="numeric"
                                                placeholder={RATE_MINIMUM_EXAMPLE}
                                                style={styles.input}
                                            />
                                            <TextInput
                                                label="Sunday Rate (AUD)"
                                                value={form.rate_sunday}
                                                onChangeText={v => setForm(p => ({ ...p, rate_sunday: v }))}
                                                mode="outlined"
                                                keyboardType="numeric"
                                                placeholder={RATE_MINIMUM_EXAMPLE}
                                                style={styles.input}
                                            />
                                            <TextInput
                                                label="Public Holiday Rate (AUD)"
                                                value={form.rate_public_holiday}
                                                onChangeText={v => setForm(p => ({ ...p, rate_public_holiday: v }))}
                                                mode="outlined"
                                                keyboardType="numeric"
                                                placeholder={RATE_MINIMUM_EXAMPLE}
                                                style={styles.input}
                                            />
                                            <TextInput
                                                label="Early Morning Rate (AUD)"
                                                value={form.rate_early_morning}
                                                onChangeText={v => setForm(p => ({ ...p, rate_early_morning: v }))}
                                                mode="outlined"
                                                keyboardType="numeric"
                                                placeholder={RATE_MINIMUM_EXAMPLE}
                                                style={styles.input}
                                            />
                                            <TextInput
                                                label="Late Night Rate (AUD)"
                                                value={form.rate_late_night}
                                                onChangeText={v => setForm(p => ({ ...p, rate_late_night: v }))}
                                                mode="outlined"
                                                keyboardType="numeric"
                                                placeholder={RATE_MINIMUM_EXAMPLE}
                                                style={styles.input}
                                            />
                                        </>
                                    )}
                                </>
                            )}

                            {/* TAB 6: ABOUT */}
                            {activeTab === 6 && (
                                <TextInput
                                    label="About Pharmacy"
                                    value={form.about}
                                    onChangeText={v => setForm(p => ({ ...p, about: v }))}
                                    mode="outlined"
                                    multiline
                                    numberOfLines={6}
                                    style={styles.input}
                                />
                            )}

                        </Surface>
                        </View>

                        {/* ACTIONS */}
                        {verificationPending && (
                            <Text style={styles.sectionHelper}>
                                The server accepted this pharmacy save. Editing is locked until its saved details are verified.
                                Use Verify Saved Pharmacy to retry without submitting another write.
                            </Text>
                        )}
                        {verificationPending && (
                            <Button
                                mode="contained"
                                onPress={handleVerifySaved}
                                loading={saving}
                                disabled={saving}
                            >
                                Verify Saved Pharmacy
                            </Button>
                        )}
                        <View style={styles.actions}>
                            {mode === 'edit' ? (
                                <>
                                    <Button
                                        mode="outlined"
                                        onPress={handleSave}
                                        loading={saving}
                                        disabled={saving || verificationPending}
                                        style={{ flex: 1 }}
                                    >
                                        Save Changes
                                    </Button>
                                    <View style={{ flexDirection: 'row', flex: 1, gap: 12 }}>
                                        <Button
                                            mode="outlined"
                                            onPress={() => activeTab > 0 && setActiveTab(p => p - 1)}
                                            disabled={saving || verificationPending || activeTab === 0}
                                            style={{ flex: 1 }}
                                        >
                                            Back
                                        </Button>
                                        <Button
                                            mode="contained"
                                            onPress={handleNext}
                                            disabled={saving || verificationPending || activeTab === lastTabIndex}
                                            style={{ flex: 1 }}
                                        >
                                            Next
                                        </Button>
                                    </View>
                                </>
                            ) : (
                                <>
                                    <Button
                                        mode="outlined"
                                        onPress={() => activeTab > 0
                                            ? setActiveTab(p => p - 1)
                                            : onContinueLater ? void handleContinueLater() : (onCancel ? onCancel() : router.back())}
                                        disabled={saving || verificationPending}
                                        style={{ flex: 1 }}
                                    >
                                        {activeTab > 0 ? 'Back' : onContinueLater ? 'Save & Continue Later' : 'Cancel'}
                                    </Button>
                                    <Button
                                        mode="contained"
                                        onPress={activeTab === lastTabIndex ? handleSave : handleNext}
                                        loading={activeTab === lastTabIndex ? saving : false}
                                        disabled={saving || verificationPending}
                                        style={{ flex: 1 }}
                                    >
                                        {activeTab === lastTabIndex ? 'Create Pharmacy' : 'Next'}
                                    </Button>
                                </>
                            )}
                        </View>
                    </ScrollView>
                )}

                <Portal>
                    <TimePickerModal
                        visible={Boolean(activeTimeField) && !saving && !verificationPending}
                        onDismiss={() => setActiveTimeField(null)}
                        onConfirm={({ hours, minutes }) => {
                            if (!activeTimeField || saving || verificationPending) return;
                            setForm((prev) => ({
                                ...prev,
                                [activeTimeField.key]: formatTimeValue(hours, minutes),
                            }));
                            setActiveTimeField(null);
                        }}
                        hours={parseTimeValue(activeTimeField ? form[activeTimeField.key as keyof typeof form] as string : '').hours}
                        minutes={parseTimeValue(activeTimeField ? form[activeTimeField.key as keyof typeof form] as string : '').minutes}
                        label={activeTimeField ? `Select ${activeTimeField.label}` : 'Select time'}
                        use24HourClock
                    />
                </Portal>
            </KeyboardAvoidingView>
        </SafeAreaView >
    );
}

