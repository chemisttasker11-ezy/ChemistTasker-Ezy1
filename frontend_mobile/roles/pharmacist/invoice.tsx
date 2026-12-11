import React, { useEffect, useState, useCallback } from 'react';
import { FlatList, RefreshControl, StyleSheet, View, TouchableOpacity } from 'react-native';
import { Text, Card, Button, Chip, IconButton, FAB } from 'react-native-paper';
import { BrandActivityIndicator as ActivityIndicator } from '@/components/ui/BrandActivityIndicator';
import { useRouter } from 'expo-router';
import { getInvoices } from '@chemisttasker/shared-core';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { colors, themed } from '@/constants/tokens';

type Invoice = {
  id: number;
  status?: string;
  total_amount?: string;
  reference?: string;
  created_at?: string;
  updated_at?: string;
};

export default function PharmacistInvoiceScreen() {
  const router = useRouter();
  const [items, setItems] = useState<Invoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await getInvoices();
      setItems(Array.isArray(data) ? data : ((data as any)?.results ?? []));
      setError(null);
    } catch (err: any) {
      setError(err?.message || 'Unable to load invoices');
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  const getStatusColor = (status?: string) => {
    switch (status?.toLowerCase()) {
      case 'paid':
        return themed('#10B981', colors.status.green.fg);
      case 'pending':
        return themed('#F59E0B', colors.status.amber.fg);
      case 'overdue':
        return themed('#EF4444', colors.status.red.fg);
      default:
        return colors.textSubtle;
    }
  };

  const getStatusBg = (status?: string) => {
    switch (status?.toLowerCase()) {
      case 'paid':
        return themed('#D1FAE5', colors.status.green.bg);
      case 'pending':
        return themed('#FEF3C7', colors.status.amber.bg);
      case 'overdue':
        return themed('#FEE2E2', colors.status.red.bg);
      default:
        return themed('#F3F4F6', colors.surfaceMuted);
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right']}>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text variant="headlineMedium" style={styles.headerTitle}>Invoices</Text>
          <Text variant="bodyMedium" style={styles.headerSubtitle}>Manage your payments</Text>
        </View>
        <IconButton
          icon="plus-circle"
          size={28}
          iconColor={colors.accent}
          onPress={() => router.push('/pharmacist/invoice/new' as any)}
        />
      </View>

      {loading && !refreshing ? (
        <View style={styles.loader}>
          <ActivityIndicator size="large" color={colors.accent} />
        </View>
      ) : error ? (
        <Card mode="outlined" style={styles.errorCard}>
          <Card.Content style={styles.errorContent}>
            <IconButton icon="alert-circle" size={32} iconColor={themed('#EF4444', colors.status.red.fg)} />
            <Text variant="titleMedium" style={{ color: themed('#EF4444', colors.status.red.fg) }}>Error loading invoices</Text>
            <Text variant="bodyMedium" style={styles.muted}>{error}</Text>
            <Button mode="contained" buttonColor={colors.accent} style={{ marginTop: 12 }} onPress={load}>
              Retry
            </Button>
          </Card.Content>
        </Card>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => String(item.id)}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />}
          contentContainerStyle={styles.listContent}
          renderItem={({ item }) => (
            <TouchableOpacity
              activeOpacity={0.9}
              onPress={() => router.push(`/pharmacist/invoice/${item.id}` as any)}
            >
              <Card style={styles.invoiceCard}>
                <Card.Content style={styles.cardContent}>
                  <View style={styles.row}>
                    <View style={styles.iconBox}>
                      <IconButton icon="file-document-outline" size={24} iconColor={colors.accent} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text variant="titleMedium" style={styles.invoiceTitle}>
                        Invoice #{item.id}
                      </Text>
                      <Text variant="bodySmall" style={styles.date}>
                        {item.created_at ? new Date(item.created_at).toLocaleDateString() : 'Date N/A'}
                      </Text>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text variant="titleMedium" style={styles.amount}>
                        {item.total_amount || '$0.00'}
                      </Text>
                      <Chip
                        compact
                        style={[styles.statusChip, { backgroundColor: getStatusBg(item.status) }]}
                        textStyle={{ color: getStatusColor(item.status), fontSize: 11, fontWeight: '600' }}
                      >
                        {item.status || 'Unknown'}
                      </Chip>
                    </View>
                  </View>
                </Card.Content>
              </Card>
            </TouchableOpacity>
          )}
          ListEmptyComponent={
            <View style={styles.emptyState}>
              <IconButton icon="file-document-remove-outline" size={64} iconColor={colors.divider} />
              <Text variant="titleMedium" style={styles.emptyTitle}>No invoices found</Text>
              <Text variant="bodyMedium" style={styles.emptyDesc}>
                Your invoices will appear here once generated.
              </Text>
            </View>
          }
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.surfaceMuted,
  },
  header: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 16,
  },
  headerTitle: {
    fontWeight: 'bold',
    color: colors.textStrong,
  },
  headerSubtitle: {
    color: colors.textSubtle,
    marginTop: 4,
  },
  listContent: {
    paddingHorizontal: 20,
    paddingBottom: 24,
  },
  loader: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  invoiceCard: {
    marginBottom: 12,
    borderRadius: 16,
    backgroundColor: colors.surfaceBg,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
  },
  cardContent: {
    padding: 16,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  iconBox: {
    width: 48,
    height: 48,
    borderRadius: 12,
    backgroundColor: colors.accentSoftBg,
    justifyContent: 'center',
    alignItems: 'center',
  },
  invoiceTitle: {
    fontWeight: '600',
    color: colors.textStrong,
  },
  date: {
    color: colors.textSubtle,
  },
  amount: {
    fontWeight: 'bold',
    color: colors.textStrong,
    marginBottom: 4,
  },
  statusChip: {
    height: 24,
    alignItems: 'center',
  },
  errorCard: {
    margin: 20,
    backgroundColor: colors.dangerSoftBg,
    borderColor: themed('#FECACA', colors.border),
  },
  errorContent: {
    alignItems: 'center',
    gap: 8,
  },
  muted: {
    color: colors.textSubtle,
    textAlign: 'center',
  },
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 24,
    paddingHorizontal: 32,
  },
  emptyTitle: {
    color: themed('#374151', colors.textSecondary),
    fontWeight: '600',
    marginTop: 16,
  },
  emptyDesc: {
    color: colors.textFaint,
    textAlign: 'center',
    marginTop: 8,
  },
});
