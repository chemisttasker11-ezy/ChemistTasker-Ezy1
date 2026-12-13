import React from 'react';
import { Dialog as PaperDialog } from 'react-native-paper';
import { radius } from '@/constants/tokens';

type DialogProps = React.ComponentProps<typeof PaperDialog>;

/**
 * Paper draws dialog corners at 7 × theme.roundness (84 with our roundness of 12), which turns a short
 * dialog into a pill. Every dialog uses card corners instead; a caller's own style still wins.
 */
function DialogBase({ style, ...props }: DialogProps) {
  return <PaperDialog {...props} style={[styles.dialog, style]} />;
}

const styles = { dialog: { borderRadius: radius.card } } as const;

export const Dialog = Object.assign(DialogBase, {
  Title: PaperDialog.Title,
  Content: PaperDialog.Content,
  Actions: PaperDialog.Actions,
  ScrollArea: PaperDialog.ScrollArea,
  Icon: PaperDialog.Icon,
});
