import { FC, useState } from 'react';
import { Avatar, Box, Typography, Tooltip, Menu, MenuItem, IconButton, ListItemIcon, ListItemText } from '@mui/material';
import MoreHorizIcon from '@mui/icons-material/MoreHoriz';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import PushPinIcon from '@mui/icons-material/PushPin';
import { ChatRoom } from './types';
import { listTimeLabel } from './chatFormat';

interface ChatListItemProps {
  room: ChatRoom;
  isActive: boolean;
  onSelect: (roomId: number) => void;
  previewOverride?: string;
  displayName: string;
  avatarUrl?: string | null;
  avatarLabel: string;
  isCollapsed: boolean;
  onEdit: (room: ChatRoom) => void;
  onDelete: (roomId: number, roomName: string) => void;
  onTogglePin: (roomId: number) => void;
}



export const ChatListItem: FC<ChatListItemProps> = ({
  room,
  isActive,
  onSelect,
  previewOverride,
  displayName,
  avatarUrl,
  avatarLabel,
  isCollapsed,
  onEdit,
  onDelete,
  onTogglePin,

}) => {
  const [menuAnchor, setMenuAnchor] = useState<null | HTMLElement>(null);

  const handleOpenMenu = (event: React.MouseEvent<HTMLElement>) => {
    event.stopPropagation();
    setMenuAnchor(event.currentTarget);
  };

  const handleCloseMenu = () => {
    setMenuAnchor(null);
  };

  const canShowEdit = room.type === 'GROUP' && !room.pharmacy && room.can_manage === true;
  const canShowDelete = !room.pharmacy && room.can_delete === true;

  const isPinnable = true;
  const lastMessage = room.last_message;
  const unread = room.unread_count || 0;
  const preview =
    lastMessage?.is_deleted ? 'This message was deleted' :
    (previewOverride && previewOverride.trim()) ||
    (lastMessage?.body?.trim()) ||
    (lastMessage ? '📎 Attachment' : unread ? 'Unread messages' : 'No message preview');
  const fromMe = Boolean(lastMessage && room.my_membership_id && lastMessage.sender === room.my_membership_id);
  const stamp = listTimeLabel(lastMessage?.created_at || room.updated_at);
  const label = `${displayName}${unread ? `, ${unread} unread` : ''}${room.is_pinned ? ', pinned' : ''}`;

  const listItemContent = (
    <Box
      className="sidebar-item"
      sx={{
        display: 'flex', alignItems: 'center', borderRadius: '14px',
        bgcolor: isActive ? 'var(--chat-selected)' : 'transparent',
        '&:hover': { bgcolor: isActive ? 'var(--chat-selected)' : 'var(--chat-hover)' },
        width: isCollapsed ? 'fit-content' : '100%',
        margin: isCollapsed ? '0 auto' : 0,
        pr: isCollapsed ? 0 : 0.5,
      }}
    >
      <Box
        role="button"
        tabIndex={0}
        aria-label={label}
        aria-current={isActive ? 'true' : undefined}
        onClick={() => onSelect(room.id)}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(room.id); }
        }}
        sx={{
          display: 'flex',
          gap: 1.5,
          alignItems: 'center',
          px: 1.25,
          py: 1.1,
          borderRadius: '14px',
          cursor: 'pointer',
          '&:focus-visible': { outline: '2px solid var(--ct-accent-strong)', outlineOffset: -2 },
          flex: isCollapsed ? '0 0 auto' : '1 1 auto',
          minWidth: 0,
        }}
        className="sidebar-open-conversation"
      >
        <Box sx={{ position: 'relative', width: 44, height: 44, flexShrink: 0 }}>
          <Avatar
            src={avatarUrl || undefined}
            alt={displayName}
            sx={{
              width: 44,
              height: 44,
              fontSize: 15,
              fontWeight: 600,
              bgcolor: avatarUrl ? 'transparent' : 'var(--ct-tone-violet-bg)',
              color: avatarUrl ? 'inherit' : 'var(--ct-tone-violet-fg)',
            }}
          >
            {!avatarUrl ? avatarLabel : null}
          </Avatar>
          {isCollapsed && unread > 0 && (
            <Box
              aria-hidden
              sx={{
                position: 'absolute', top: -2, right: -2, minWidth: 18, height: 18, px: 0.5, borderRadius: '999px',
                bgcolor: '#C000B4', color: '#fff', fontSize: 10.5, fontWeight: 600,
                display: 'flex', alignItems: 'center', justifyContent: 'center', border: '2px solid var(--chat-surface)',
              }}
            >
              {unread > 99 ? '99+' : unread}
            </Box>
          )}
        </Box>

        {!isCollapsed && (
          <Box sx={{ minWidth: 0, flex: 1, display: 'flex', alignItems: 'center', gap: 0.5 }} className="meta">
            <Box sx={{ minWidth: 0, flex: 1 }}>
              <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1 }}>
                <Typography noWrap className="name" sx={{ flex: 1, minWidth: 0, fontSize: 14.5, fontWeight: unread ? 600 : 500, color: 'var(--chat-text)' }}>
                  {displayName}
                </Typography>
                {stamp && (
                  <Typography component="span" sx={{ flexShrink: 0, fontSize: 12, color: unread ? 'var(--ct-accent-strong)' : 'var(--chat-muted)', fontWeight: unread ? 600 : 400, fontVariantNumeric: 'tabular-nums' }}>
                    {stamp}
                  </Typography>
                )}
              </Box>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 0.25 }}>
                <Typography
                  noWrap
                  className="preview"
                  sx={{ flex: 1, minWidth: 0, fontSize: 13, fontWeight: unread ? 600 : 400 }}
                >
                  {room.is_pinned && <PushPinIcon sx={{ fontSize: 13, mr: 0.5, verticalAlign: '-2px', color: 'var(--chat-muted)' }} aria-hidden />}
                  {fromMe && preview === lastMessage?.body?.trim() ? `You: ${preview}` : preview}
                </Typography>
                {unread > 0 && (
                  <Box
                    aria-hidden
                    sx={{
                      minWidth: 20, height: 20, px: 0.75, borderRadius: '999px', bgcolor: '#C000B4', color: '#fff',
                      fontSize: 11.5, fontWeight: 600, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                    }}
                  >
                    {unread > 99 ? '99+' : unread}
                  </Box>
                )}
              </Box>
            </Box>

          </Box>
        )}
      </Box>
      {!isCollapsed && (
        <IconButton
          className="options-button"
          onClick={handleOpenMenu}
          aria-label={`Options for ${displayName}`}
          aria-haspopup="menu"
          aria-expanded={Boolean(menuAnchor)}
          sx={{ width: 44, height: 44, flexShrink: 0, color: 'var(--chat-text)',
            '&:focus-visible': { outline: '2px solid var(--ct-accent-strong)', outlineOffset: -2 } }}
        >
          <MoreHorizIcon fontSize="small" />
        </IconButton>
      )}
    </Box>
  );

  return (
    <>
      {isCollapsed ? (
        <Tooltip title={displayName} placement="right" arrow>
          {listItemContent}
        </Tooltip>
      ) : (
        listItemContent
      )}
      <Menu anchorEl={menuAnchor} open={Boolean(menuAnchor)} onClose={handleCloseMenu}>
        {isPinnable && (
            <MenuItem onClick={(e) => {
                e.stopPropagation();
                onTogglePin(room.id);
                handleCloseMenu();
            }}>
                <ListItemIcon><PushPinIcon fontSize="small" /></ListItemIcon>
                <ListItemText>{room.is_pinned ? 'Unpin conversation' : 'Pin conversation'}</ListItemText>
            </MenuItem>
        )}
        {canShowEdit && (
          <MenuItem onClick={() => { onEdit(room); handleCloseMenu(); }}>
            <ListItemIcon><EditIcon fontSize="small" /></ListItemIcon>
            <ListItemText>Edit group</ListItemText>
          </MenuItem>
        )}
        {canShowDelete && (
          <MenuItem onClick={() => { onDelete(room.id, displayName); handleCloseMenu(); }} sx={{ color: 'error.main' }}>
            <ListItemIcon><DeleteIcon fontSize="small" /></ListItemIcon>
            <ListItemText>Delete conversation</ListItemText>
          </MenuItem>
        )}
      </Menu>
    </>
  );
};
