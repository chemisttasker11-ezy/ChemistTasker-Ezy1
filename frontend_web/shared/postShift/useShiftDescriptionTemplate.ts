import { useState, useEffect, useMemo, useRef, type Dispatch, type SetStateAction } from 'react';
import { getApiConfig, listShiftDescriptionTemplates, saveShiftDescriptionTemplate, deleteShiftDescriptionTemplate, type ShiftDescriptionTemplateApi } from '@chemisttasker/shared-core';

type ShiftDescriptionTemplate = ShiftDescriptionTemplateApi;
interface DescriptionOptions {
  scopeKey: string; pharmacyId: number | ''; roleNeeded: string; editingShiftId: string | null;
  description: string; setDescription: Dispatch<SetStateAction<string>>;
  showSnackbar: (message: string, severity?: 'success' | 'error') => void;
}
type Scope = { generation: number; active: boolean; busy: boolean };
type Snapshot = {
  scope: Scope; template: ShiftDescriptionTemplate | null; loading: boolean;
  error: string; mutation: 'save' | 'delete' | null;
};
const empty = (scope: Scope, loading = false): Snapshot =>
  ({ scope, template: null, loading, error: '', mutation: null });
const loadError = (error: unknown) => {
  const status = (error as { status?: number; response?: { status?: number } })?.status
    ?? (error as { response?: { status?: number } })?.response?.status;
  return status === 403 ? 'You do not have access to this saved description.'
    : status === 401 ? 'Your session has expired. Sign in again to load the saved description.'
    : 'Could not load the saved description.';
};

/** A pharmacy/role template is not the current shift description or a named posting pattern. */
export function useShiftDescriptionTemplate({ scopeKey, pharmacyId, roleNeeded, editingShiftId, description, setDescription, showSnackbar }: DescriptionOptions) {
  const config = getApiConfig();
  const session = config.getSessionGeneration?.();
  const baseURL = config.baseURL;
  const ownerIdentity = JSON.stringify([scopeKey, baseURL, session]);
  const identity = JSON.stringify([ownerIdentity, pharmacyId, roleNeeded, editingShiftId]);
  const scope = useMemo<Scope>(() => ({ generation: 0, active: false, busy: false }), [identity]);
  const live = useRef({ scope, description, descriptionEdited: false, setDescription, showSnackbar });
  const descriptionEdited = live.current.scope === scope && (live.current.descriptionEdited || live.current.description !== description);
  live.current = { scope, description, descriptionEdited, setDescription, showSnackbar };
  const applied = useRef<{ ownerIdentity: string; key: string | null }>({ ownerIdentity, key: null });
  if (applied.current.ownerIdentity !== ownerIdentity) applied.current = { ownerIdentity, key: null };
  // Existing copy and private-draft restore paths use this to suppress automatic template insertion.
  const setDescriptionTemplateAutoAppliedKey = (key: string | null) => {
    if (applied.current.ownerIdentity === ownerIdentity && getApiConfig().getSessionGeneration?.() === session
      && getApiConfig().baseURL === baseURL) applied.current.key = key;
  };
  const templateKey = pharmacyId && roleNeeded ? `${pharmacyId}:${roleNeeded}` : null;
  const [snapshot, setSnapshot] = useState<Snapshot>(() => empty(scope, Boolean(templateKey)));
  const view = snapshot.scope === scope ? snapshot : empty(scope, Boolean(templateKey));
  const [retry, setRetry] = useState(0);
  const liveView = useRef(view);
  liveView.current = view;
  const renderedGeneration = scope.generation;
  const isCurrent = () => live.current.scope === scope && scope.active
    && getApiConfig().getSessionGeneration?.() === session && getApiConfig().baseURL === baseURL;
  const canAct = () => isCurrent() && scope.generation === renderedGeneration
    && liveView.current === view && !scope.busy;

  useEffect(() => {
    scope.active = true;
    return () => { scope.active = false; scope.generation++; };
  }, [scope]);

  useEffect(() => {
    const ticket = ++scope.generation;
    const current = () => isCurrent() && scope.generation === ticket;
    setSnapshot(empty(scope, Boolean(templateKey)));
    if (!templateKey) {
      applied.current.key = null;
      return;
    }
    void (async () => {
      try {
        const list = await listShiftDescriptionTemplates(Number(pharmacyId), roleNeeded);
        if (!current()) return;
        const template = list[0] ?? null;
        setSnapshot({ ...empty(scope), template });
        if (template?.description && !editingShiftId && !live.current.descriptionEdited && !live.current.description.trim()
          && applied.current.key !== templateKey) {
          applied.current.key = templateKey;
          live.current.setDescription(previous => !current() || live.current.descriptionEdited || previous.trim() ? previous : template.description);
        }
      } catch (error) {
        if (current()) setSnapshot({ ...empty(scope), error: loadError(error) });
      }
    })();
    return () => { scope.generation++; };
  }, [scope, retry]);

  const retryDescriptionTemplate = () => {
    if (!canAct() || !templateKey) return;
    // Invalidate an earlier read before a retry render.
    scope.generation++;
    setSnapshot(empty(scope, true));
    setRetry(previous => previous + 1);
  };
  const handleUseDescriptionTemplate = () => {
    if (!canAct() || view.loading || view.error || view.mutation || !view.template?.description) return;
    live.current.setDescription(view.template.description);
  };
  const mutate = async (kind: 'save' | 'delete', templateId?: number) => {
    if (!canAct() || !templateKey || view.loading || view.error || view.mutation) return;
    if (kind === 'delete' && (!templateId || view.template?.id !== templateId)) return;
    const text = live.current.description;
    if (kind === 'save' && !text.trim()) return;
    scope.busy = true;
    const ticket = ++scope.generation;
    const current = () => isCurrent() && scope.generation === ticket;
    setSnapshot({ ...view, mutation: kind });
    try {
      const template = kind === 'save'
        ? await saveShiftDescriptionTemplate(Number(pharmacyId), roleNeeded, text)
        : (await deleteShiftDescriptionTemplate(templateId!), null);
      if (!current()) return;
      applied.current.key = templateKey;
      setSnapshot({ ...empty(scope), template });
      live.current.showSnackbar(kind === 'save' ? 'Description template saved for this role' : 'Description template removed', 'success');
    } catch {
      if (current()) {
        setSnapshot({ ...view, mutation: null });
        live.current.showSnackbar(kind === 'save' ? 'Unable to save description template' : 'Unable to delete description template', 'error');
      }
    } finally {
      scope.busy = false;
    }
  };
  const handleSaveDescriptionTemplate = () => mutate('save');
  const handleDeleteDescriptionTemplate = (templateId: number) => mutate('delete', templateId);

  return { setDescriptionTemplateAutoAppliedKey, descriptionTemplate: view.template,
    descriptionTemplateLoading: view.loading, descriptionTemplateError: view.error,
    descriptionTemplateSaving: view.mutation !== null, descriptionTemplateDeleting: view.mutation === 'delete',
    retryDescriptionTemplate, handleUseDescriptionTemplate, handleSaveDescriptionTemplate, handleDeleteDescriptionTemplate };
}
