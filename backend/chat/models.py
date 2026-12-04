"""Chat: conversations (pharmacy community groups and direct messages), their participants, messages and reactions."""
from django.db import models
from django.conf import settings
from chat.uploads import chat_upload_path
from chat.attachment_storage import ChatAttachmentStorage
from memberships.models import Membership


class Conversation(models.Model):
    class Type(models.TextChoices):
        GROUP = "GROUP", "Group"
        DM = "DM", "Direct"

    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        related_name='created_conversations'
    )
    type = models.CharField(max_length=8, choices=Type.choices, default=Type.GROUP)
    title = models.CharField(max_length=255, blank=True)
    dm_key = models.CharField(max_length=63, blank=True, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    pinned_message = models.ForeignKey(
        'Message',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='+' # No reverse relation needed
    )

    # 👇 THIS IS THE MISSING FIELD TO ADD
    # This links a conversation to a pharmacy, identifying it as a "community" chat.
    pharmacy = models.ForeignKey(
        'client_profile.Pharmacy',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='group_conversations'
    )

    class Meta:
        indexes = [
            models.Index(fields=['created_by', 'updated_at']),
            models.Index(fields=['updated_at']),
            models.Index(fields=['pharmacy']),
            models.Index(fields=['dm_key']),
        ]
        constraints = [
            # This rule prevents duplicate community chats for the same pharmacy.
            models.UniqueConstraint(
                fields=['pharmacy'],
                name='uniq_community_chat_per_pharmacy',
                condition=models.Q(pharmacy__isnull=False)
            ),
            models.UniqueConstraint(fields=['dm_key'],
                                    name='uniq_dm_per_user_pair',
                                    condition=~models.Q(dm_key="")),
        ]

    def __str__(self):
        return self.title or f"Conversation {self.id}"


class Participant(models.Model):
    conversation = models.ForeignKey('chat.Conversation',
                                     on_delete=models.CASCADE,
                                     related_name='participants')
    membership = models.ForeignKey(Membership, on_delete=models.SET_NULL, null=True, blank=True, related_name='chat_participations')
    is_admin = models.BooleanField(default=False)
    joined_at = models.DateTimeField(auto_now_add=True)
    last_read_at = models.DateTimeField(null=True, blank=True)

    # FIX: Add is_pinned field to track pinning on a per-user basis.
    is_pinned = models.BooleanField(default=False)
    # Per-user pinned message (replaces global conversation.pinned_message for user-specific pins)
    pinned_message = models.ForeignKey(
        'chat.Message',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='pinned_by_participants'
    )

    class Meta:
        unique_together = [('conversation', 'membership')]
        indexes = [
            models.Index(fields=['conversation']),
            models.Index(fields=['membership']),
        ]

    def __str__(self):
        return f"Participant m#{self.membership_id} in c#{self.conversation_id}"


class Message(models.Model):
    """
    A message in a conversation.
    Attachments use your existing MEDIA storage config.
    """
    conversation = models.ForeignKey('chat.Conversation',
                                     on_delete=models.CASCADE,
                                     related_name='messages')
    sender = models.ForeignKey('client_profile.Membership',
                               on_delete=models.SET_NULL,
                               null=True, blank=True,
                               related_name='sent_messages')
    body = models.TextField(blank=True)
    attachment = models.FileField(upload_to=chat_upload_path, storage=ChatAttachmentStorage(), null=True, blank=True)
    attachment_scan_state = models.CharField(max_length=16, default='unverified', choices=[('unverified', 'Unverified'), ('clean', 'Clean'), ('rejected', 'Rejected')])
    attachment_filename = models.CharField(max_length=255, null=True, blank=True)

    created_at = models.DateTimeField(auto_now_add=True)

    reaction_revision = models.PositiveBigIntegerField(default=0)
    is_deleted = models.BooleanField(default=False)
    is_edited = models.BooleanField(default=False)
    moderated_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL,
                                     null=True, blank=True, related_name='+')
    moderated_at = models.DateTimeField(null=True, blank=True)
    original_body = models.TextField(blank=True, null=True, help_text="Stores the original message body before an edit.")

    class Meta:
        ordering = ['created_at']
        indexes = [
            models.Index(fields=['conversation', 'created_at']),
            models.Index(fields=['sender']),
            models.Index(fields=['conversation', 'id']),
        ]

    def __str__(self):
        return f"Msg#{self.id} by m#{self.sender_id} in c#{self.conversation_id}"


class MessageReaction(models.Model):
    # Legacy quick-reaction presets remain available to existing consumers.
    REACTION_CHOICES = [
        ('👍', 'Thumbs Up'),
        ('❤️', 'Heart'),
        ('🔥', 'Fire'),
        ('💩', 'Poop'),
    ]

    message = models.ForeignKey(Message, on_delete=models.CASCADE, related_name='reactions')
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='message_reactions')
    reaction = models.CharField(max_length=32)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        # Ensures a user can only give one type of reaction per message
        unique_together = ('message', 'user', 'reaction')
        ordering = ['created_at']

    def __str__(self):
        return f"{self.user} reacted with {self.reaction} to message {self.message.id}"


# --- Helper for DM key -------------------------------------------------------
def make_dm_key(user_id_a: int, user_id_b: int) -> str:
    """
    Deterministic pair key so the same two users map to the same DM room.
    e.g., make_dm_key(45, 12) -> '12:45'
    """
    a, b = sorted([int(user_id_a), int(user_id_b)])
    return f"{a}:{b}"


class AttachmentDeletion(models.Model):
    """Durable cleanup intent; contains storage keys, never public URLs."""
    object_name = models.CharField(max_length=1024, unique=True)
    reason = models.CharField(max_length=32)
    created_at = models.DateTimeField(auto_now_add=True)
    completed_at = models.DateTimeField(null=True, blank=True)
    attempts = models.PositiveIntegerField(default=0)
    last_error_code = models.CharField(max_length=64, blank=True, default='')

    class Meta:
        indexes = [models.Index(fields=['completed_at', 'created_at'], name='chat_attachment_cleanup')]


class ChatReport(models.Model):
    """A private moderation intake, independent of booking incidents and cancellations.

    Numeric room/message references survive ordinary conversation deletion.
    Account references are nullable to respect existing account-erasure policy.
    """
    class Reason(models.TextChoices):
        HARASSMENT = 'harassment', 'Harassment or abuse'
        SPAM = 'spam', 'Spam or scam'
        PRIVACY = 'privacy', 'Privacy or confidential information'
        INAPPROPRIATE = 'inappropriate', 'Offensive or inappropriate'
        OTHER = 'other', 'Something else'

    reporter = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL,
                                 null=True, related_name='+')
    reported_user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL,
                                      null=True, related_name='+')
    room_id = models.PositiveBigIntegerField()
    message_id = models.PositiveBigIntegerField(null=True, blank=True)
    subject_key = models.CharField(max_length=80)
    reason = models.CharField(max_length=24, choices=Reason.choices)
    details = models.CharField(max_length=500, blank=True)
    reported_body = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    assigned_to = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL,
                                    null=True, blank=True, related_name='assigned_chat_reports')
    assigned_at = models.DateTimeField(null=True, blank=True)
    resolved_at = models.DateTimeField(null=True, blank=True)
    resolved_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL,
                                    null=True, blank=True, related_name='+')

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['reporter', 'subject_key'], name='uniq_chat_report_subject'),
        ]
        ordering = ['-created_at']


class ChatReportReview(models.Model):
    """Append-only service audit of named claims and resolutions."""
    report = models.ForeignKey(ChatReport, on_delete=models.CASCADE, related_name='reviews')
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name='+')
    action = models.CharField(max_length=16, choices=[('claimed', 'Claimed'), ('resolved', 'Resolved')])
    created_at = models.DateTimeField(auto_now_add=True)


class ChatBlock(models.Model):
    """Private account-owned DM preference; shared team conversations are unaffected."""
    blocker = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='+')
    blocked = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['blocker', 'blocked'], name='uniq_private_chat_block'),
            models.CheckConstraint(condition=~models.Q(blocker=models.F('blocked')), name='chat_block_not_self'),
        ]
