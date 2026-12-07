import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, finance, type FinanceCustomer, type FinanceExpense, type FinanceInvoice, type FinanceItem } from '@chemisttasker/shared-core';
import { errorMessage } from './helpers';
import { getSessionGeneration } from '../../../landing_next/shared/browser-session';

type ReceivedFailure = 'stale' | 'unavailable' | 'denied';
const statusOf = (error: unknown) => error instanceof ApiError ? error.status : undefined;

/** One owner for list requests. Mode changes, retries and refreshes invalidate older replies. */
export function useFinanceData(receivedMode: boolean, enabled = true) {
  const generation = useRef(0);
  const [customers, setCustomers] = useState<FinanceCustomer[]>([]);
  const [items, setItems] = useState<FinanceItem[]>([]);
  const [invoices, setInvoices] = useState<FinanceInvoice[]>([]);
  const [receivedInvoices, setReceivedInvoices] = useState<FinanceInvoice[]>([]);
  const receivedSnapshot = useRef(false);
  const [receivedFailure, setReceivedFailure] = useState<ReceivedFailure | null>(null);
  const [expenses, setExpenses] = useState<FinanceExpense[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState('');
  const [attempt, setAttempt] = useState(0);

  const reload = useCallback(async () => {
    const request = ++generation.current;
    if (receivedMode) {
      const session = getSessionGeneration();
      const current = () => request === generation.current && getSessionGeneration() === session;
      try {
        const next = await finance.receivedInvoices();
        if (!current()) return;
        receivedSnapshot.current = next.length > 0;
        setReceivedInvoices(next);
        setReceivedFailure(null);
        setLoadFailed('');
      } catch (error) {
        if (!current()) return;
        const status = statusOf(error);
        const denied = status === 401 || status === 403;
        // Only keep a previous, same-scope read for an interrupted check, never a definite denial.
        const recoverable = status == null || status === 429 || status >= 500;
        if (recoverable && receivedSnapshot.current) setReceivedFailure('stale');
        else {
          receivedSnapshot.current = false;
          setReceivedInvoices([]);
          setReceivedFailure(denied ? 'denied' : 'unavailable');
        }
        throw error;
      }
    } else {
      const [nextCustomers, nextItems, nextInvoices, nextExpenses] = await Promise.all([
        finance.customers(), finance.items(), finance.invoices(), finance.expenses(),
      ]);
      if (request !== generation.current) return;
      setCustomers(nextCustomers); setItems(nextItems); setInvoices(nextInvoices); setExpenses(nextExpenses);
    }
  }, [receivedMode]);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    setLoading(true); setLoadFailed('');
    reload().catch(error => { if (active && !receivedMode) setLoadFailed(errorMessage(error)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; generation.current += 1; };
  }, [reload, attempt, enabled, receivedMode]);

  return { customers, items, invoices, receivedInvoices, receivedFailure, expenses, loading, loadFailed, reload, retry: () => setAttempt(n => n + 1) };
}
