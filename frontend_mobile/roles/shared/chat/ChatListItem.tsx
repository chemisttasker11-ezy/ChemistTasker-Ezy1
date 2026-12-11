import React from 'react';
import { View, TouchableOpacity, StyleSheet } from 'react-native';
import { Text, Avatar, Badge, Menu, IconButton, useTheme } from 'react-native-paper';
import { formatDistanceToNow } from 'date-fns';
import type { ChatRoom } from './types';
import { colors } from '@/constants/tokens';

type Props = {
  room: ChatRoom;
  onPress: (room: ChatRoom) => void;
  onTogglePin: (room: ChatRoom) => void;
  onDelete?: (room: ChatRoom) => void;
  onEdit?: (room: ChatRoom) => void;
  onManageMembers?: (room: ChatRoom) => void;
  canPin?: boolean;
  canManageMembers?: boolean;
};

const getTitle = (room: ChatRoom) => {
  const pharm = (room as any)?.pharmacy;
  const pharmacyName = pharm && typeof pharm === 'object' ? pharm.name : undefined;
  return room.title || pharmacyName || room.id?.toString() || 'Chat';
};

export default function ChatListItem({
  room,
  onPress,
  onTogglePin,
  onDelete,
  onEdit,
  onManageMembers,
  canPin = true,
  canManageMembers,
}: Props) {
  const theme = useTheme();
  const lastMessage = (room as any)?.last_message;
  const subtitle = lastMessage?.body || 'No messages yet';
  const ts = lastMessage?.created_at || room.updated_at;
  const relativeTime = ts ? formatDistanceToNow(new Date(ts), { addSuffix: true }) : '';
  const timeLabel = relativeTime === 'less than a minute ago' ? 'Just now' : relativeTime;
  const [menuVisible, setMenuVisible] = React.useState(false);

  return (
    <TouchableOpacity style={styles.container} onPress={() => onPress(room)}>
      <Avatar.Text size={40} label={getTitle(room).slice(0, 2).toUpperCase()} style={[styles.avatar, { backgroundColor: theme.colors.primaryContainer }]} />
      <View style={styles.content}>
        <View style={styles.titleRow}>
          <Text variant="titleSmall" numberOfLines={1} style={styles.title}>
            {getTitle(room)}
          </Text>
          <View style={styles.rightBadges}>
            {room.is_pinned ? <Badge style={styles.pinBadge}>📌</Badge> : null}
            {room.unread_count ? <Badge style={[styles.badge, { backgroundColor: theme.colors.primary }]}>{room.unread_count}</Badge> : null}
            <Menu
              visible={menuVisible}
              onDismiss={() => setMenuVisible(false)}
              anchor={<IconButton icon="dots-vertical" size={18} style={{ margin: 0 }} onPress={() => setMenuVisible(true)} />}
            >
              {canPin ? <Menu.Item leadingIcon={room.is_pinned ? 'pin-off' : 'pin'} onPress={() => { setMenuVisible(false); onTogglePin(room); }} title={room.is_pinned ? 'Unpin' : 'Pin'} /> : null}
              {canManageMembers ? <Menu.Item leadingIcon="account-multiple-outline" onPress={() => { setMenuVisible(false); onManageMembers?.(room); }} title="Manage members" /> : null}
              {room.type === 'GROUP' && !room.pharmacy && room.can_manage === true ? <Menu.Item leadingIcon="pencil" onPress={() => { setMenuVisible(false); onEdit?.(room); }} title="Edit" /> : null}
              {!room.pharmacy && room.can_delete === true ? <Menu.Item leadingIcon="delete" onPress={() => { setMenuVisible(false); onDelete?.(room); }} title="Delete" /> : null}
            </Menu>
          </View>
        </View>
        <View style={styles.metaRow}>
          <Text variant="bodyMedium" numberOfLines={1} style={styles.subtitle}>
            {subtitle}
          </Text>
          {timeLabel ? (
            <Text variant="labelSmall" style={styles.time}>
              {timeLabel}
            </Text>
          ) : null}
        </View>
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    paddingVertical: 10,
    paddingHorizontal: 12,
    alignItems: 'center',
  },
  avatar: {
    marginRight: 12,
  },
  content: {
    flex: 1,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  title: {
    flex: 1,
    marginRight: 8,
  },
  badge: {
  },
  pinBadge: {
    backgroundColor: '#F59E0B',
    marginLeft: 6,
  },
  rightBadges: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  subtitle: {
    flex: 1,
    color: colors.textBody,
    marginRight: 8,
  },
  time: {
    color: colors.textSecondary,
  },
  pinAction: {
    display: 'none',
  },
  pinActionText: {
    fontSize: 12,
  },
});
