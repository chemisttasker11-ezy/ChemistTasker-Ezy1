import React, { useMemo } from 'react';
import { View, StyleSheet, FlatList, ScrollView } from 'react-native';
import { Searchbar, Button, Text, Divider, IconButton, Menu, useTheme } from 'react-native-paper';
import { Users } from 'lucide-react-native';
import { Pill } from '@/components/ui/Pill';
import type { ChatRoom } from './types';
import ChatListItem from './ChatListItem';
import { deleteRoomService } from '@chemisttasker/shared-core';
import { displayNameFromUser } from './displayName';

type Props = {
  notificationControl?: React.ReactNode;
  rooms: ChatRoom[];
  search: string;
  onSearchChange: (value: string) => void;
  onSelect: (room: ChatRoom) => void;
  onNewChat: () => void;
  onNewGroup: () => void;
  onTogglePin: (room: ChatRoom) => void;
  refreshing: boolean;
  onRefresh: () => void;
  canCreate: boolean;
  canStartDm: boolean;
  canPin: boolean;
  pharmacyTeams?: Array<{ id: number; name: string }>;
  onOpenPharmacyTeam?: (pharmacyId: number) => void;
  openingPharmacyId?: number | null;
  shiftContacts?: any[];
  onSelectShiftContact?: (contact: any) => void;
  onDeleteRoom?: (room: ChatRoom) => void;
  onEditRoom?: (room: ChatRoom) => void;
  onManageGroup?: (room: ChatRoom) => void;
  canManageGroup?: (room: ChatRoom) => boolean;
};

export default function ChatSidebar({
  notificationControl,
  rooms,
  search,
  onSearchChange,
  onSelect,
  onNewChat,
  onNewGroup,
  onTogglePin,
  refreshing,
  onRefresh,
  canCreate,
  canStartDm,
  canPin,
  pharmacyTeams = [],
  onOpenPharmacyTeam,
  openingPharmacyId = null,
  shiftContacts = [],
  onSelectShiftContact,
  onDeleteRoom,
  onEditRoom,
  onManageGroup,
  canManageGroup,
}: Props) {
  const theme = useTheme();
  const [filter, setFilter] = React.useState<'all' | 'group' | 'dm' | 'shift'>('all');
  const [createMenu, setCreateMenu] = React.useState(false);

  const filtered = useMemo(() => {
    if (!search) return rooms;
    const q = search.toLowerCase();
    return rooms.filter((room) => {
      const pharm = (room as any)?.pharmacy;
      const pharmacyName = pharm && typeof pharm === 'object' ? (pharm as any).name : '';
      const title = room.title || pharmacyName || '';
      const last = (room as any)?.last_message?.body || '';
      const looksGhost = !title && !last && !(room.unread_count && room.unread_count > 0);
      if (looksGhost) return false;
      return title.toLowerCase().includes(q) || last.toLowerCase().includes(q);
    });
  }, [rooms, search]);

  const grouped = useMemo(() => {
    const pinned = filtered.filter((r) => r.is_pinned);
    const others = filtered.filter((r) => !r.is_pinned);
    const groupChats = others.filter((r) => r.type === 'GROUP');
    const dmChats = others.filter((r) => r.type === 'DM');
    return { pinned, groupChats, dmChats };
  }, [filtered]);

  // Contact identity must be resolved by the backend using the real user ID.
  // Matching a room by display name/email could open another worker's DM when names collide.
  const shiftItems = useMemo(() => {
    return (shiftContacts || []).map((contact, index) => {
      const display = displayNameFromUser(contact.user) || contact.pharmacy_name || 'Shift Contact';
      const userId = contact?.user?.id;
      return {
        key: `shift-${userId ?? index}-${contact?.shift_id ?? index}`,
        contact,
        room: {
          id: -100000 - index,
          title: display,
          type: 'GROUP',
          unread_count: 0,
          updated_at: contact.shift_date,
          last_message: undefined,
        } as ChatRoom,
      };
    });
  }, [shiftContacts]);

  const listForFilter = useMemo(() => {
    if (filter === 'group') return grouped.groupChats;
    if (filter === 'dm') return grouped.dmChats;
    if (filter === 'shift') return shiftItems.map((s) => s.room);
    return filtered;
  }, [filter, grouped, filtered, shiftItems]);

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <View style={styles.headerRow}>
        <Text variant="titleMedium" style={{ fontWeight: '700', flex: 1 }}>Messages</Text>
        {notificationControl}
        {canCreate && !canStartDm ? (
          <Menu
            visible={createMenu}
            onDismiss={() => setCreateMenu(false)}
            anchor={<IconButton icon="plus" onPress={() => setCreateMenu(true)} />}
          >
            <Menu.Item onPress={() => { setCreateMenu(false); onNewChat(); }} title="New chat" />
            <Menu.Item onPress={() => { setCreateMenu(false); onNewGroup(); }} title="New group" />
          </Menu>
        ) : null}
      </View>
      <Searchbar
        placeholder="Search chats"
        value={search}
        onChangeText={onSearchChange}
        style={styles.search}
        inputStyle={styles.searchInput}
      />
      {canStartDm ? (
        <View style={styles.actions}>
          <Button mode="contained" onPress={onNewChat} style={styles.button}>
            New chat
          </Button>
          {canCreate && (
            <Button mode="outlined" onPress={onNewGroup} style={styles.button}>
              New group
            </Button>
          )}
        </View>
      ) : null}

      <View style={styles.filters}>
        <Pill label="All" selected={filter === 'all'} onPress={() => setFilter('all')} />
        <Pill label="Groups" selected={filter === 'group'} onPress={() => setFilter('group')} />
        <Pill label="Direct" selected={filter === 'dm'} onPress={() => setFilter('dm')} />
        <Pill label="Shifts" selected={filter === 'shift'} onPress={() => setFilter('shift')} />
      </View>

      {pharmacyTeams.length > 0 && (filter === 'all' || filter === 'group') ? (
        <View style={styles.teamSection}>
          <Text style={[styles.sectionTitle, { color: theme.colors.onSurfaceVariant }]}>Pharmacy teams</Text>
          <Text style={[styles.teamHint, { color: theme.colors.onSurfaceVariant }]}>Open your pharmacy’s shared team conversation</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.teamChips}>
            {pharmacyTeams.map(pharmacy => (
              <Pill key={pharmacy.id} style={{ maxWidth: undefined }} icon={<Users />} disabled={openingPharmacyId != null} onPress={() => onOpenPharmacyTeam?.(pharmacy.id)} accessibilityLabel={`Open ${pharmacy.name} team chat`}
                label={openingPharmacyId === pharmacy.id ? 'Opening…' : pharmacy.name} />
            ))}
          </ScrollView>
        </View>
      ) : null}
      {listForFilter.length === 0 && !(pharmacyTeams.length > 0 && (filter === 'all' || filter === 'group')) ? (
        <View style={styles.empty}>
          <Text accessibilityLiveRegion="polite">{search.trim() ? 'No conversations match' : 'No conversations found'}</Text>
          {search.trim() ? <Button onPress={() => onSearchChange('')}>Clear search</Button>
            : filter !== 'all' && rooms.length > 0 ? <Button onPress={() => setFilter('all')}>Show all conversations</Button> : null}
        </View>
      ) : (
        <ScrollView>
          {filter === 'all' && grouped.pinned.length > 0 && (
            <View style={styles.section}>
              <Text style={[styles.sectionTitle, { color: theme.colors.onSurfaceVariant }]}>Pinned</Text>
              {grouped.pinned.map((item) => (
                <ChatListItem
                  key={`p-${item.id}`}
                  room={item}
                  onPress={onSelect}
                  onTogglePin={onTogglePin}
                  canPin={canPin}
                  onDelete={onDeleteRoom}
                  onEdit={onEditRoom}
                  onManageMembers={onManageGroup}
                  canManageMembers={item.type === 'GROUP' && Boolean(canManageGroup?.(item))}
                />
              ))}
              <Divider />
            </View>
          )}

          {(filter === 'all' || filter === 'group') && grouped.groupChats.length > 0 && (
            <View style={styles.section}>
              <Text style={[styles.sectionTitle, { color: theme.colors.onSurfaceVariant }]}>Groups</Text>
              {grouped.groupChats.map((item) => (
                <ChatListItem
                  key={`g-${item.id}`}
                  room={item}
                  onPress={onSelect}
                  onTogglePin={onTogglePin}
                  canPin={canPin}
                  onDelete={onDeleteRoom}
                  onEdit={onEditRoom}
                  onManageMembers={onManageGroup}
                  canManageMembers={Boolean(canManageGroup?.(item))}
                />
              ))}
              <Divider />
            </View>
          )}

          {filter === 'shift' && shiftItems.length > 0 && (
            <View style={styles.section}>
              <Text style={[styles.sectionTitle, { color: theme.colors.onSurfaceVariant }]}>Shifts</Text>
              {shiftItems.map(({ key, room, contact }) => (
                <ChatListItem
                  key={key}
                  room={room}
                  onPress={() => onSelectShiftContact?.(contact)}
                  onTogglePin={() => {}}
                  canPin={false}
                />
              ))}
              <Divider />
            </View>
          )}

          {(filter === 'all' || filter === 'dm') && grouped.dmChats.length > 0 && (
            <View style={styles.section}>
              <Text style={[styles.sectionTitle, { color: theme.colors.onSurfaceVariant }]}>Direct</Text>
              {grouped.dmChats.map((item) => (
                <ChatListItem
                  key={`dm-${item.id}`}
                  room={item}
                  onPress={onSelect}
                  onTogglePin={onTogglePin}
                  canPin={canPin}
                  onDelete={onDeleteRoom}
                  onEdit={onEditRoom}
                  onManageMembers={onManageGroup}
                  canManageMembers={false}
                />
              ))}
            </View>
          )}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: 12,
    gap: 8,
  },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  search: {
    borderRadius: 12,
  },
  searchInput: {
    fontSize: 14,
  },
  actions: { flexDirection: 'row', gap: 8 },
  button: { borderRadius: 12, flex: 1 },
  filters: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 8,
  },
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 0,
  },
  teamSection: { paddingVertical: 12, gap: 8 },
  teamHint: { fontSize: 12 },
  teamChips: { gap: 8, paddingVertical: 4, paddingRight: 16 },
  section: { paddingVertical: 6 },
  sectionTitle: { fontWeight: '700' },
});
