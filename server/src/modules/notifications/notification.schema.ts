import { z } from 'zod';
import { idList, requiredText } from '../shared/utils/validation.js';
import type { NotificationType } from './notification.types.js';

const priority = z.enum(['low', 'normal', 'high', 'urgent']).optional();
const channel = z.enum(['push', 'in_app', 'sms', 'email']).optional();
// Free-form on purpose: templates are keyed by type and institutions may use
// types beyond the built-in list. Bounded to the column-friendly size.
const type = z
  .string()
  .trim()
  .min(1)
  .max(50)
  .transform((v) => v as NotificationType)
  .optional();
const title = requiredText(300);
const body = requiredText(5000);
/** Opaque deep-link payload forwarded to the device; size-bounded. */
const data = z
  .record(z.string().max(100), z.unknown())
  .refine((v) => JSON.stringify(v).length <= 4000, 'data must be at most 4000 bytes when serialized')
  .optional();

export const RegisterTokenSchema = z.object({
  token: requiredText(500),
  platform: z.enum(['ios', 'android', 'web']),
  deviceName: z.string().max(200).optional().default(''),
});

export const ClearNotificationsSchema = z.object({
  /** Inbox notification ids. */
  ids: z.array(z.string().min(1).max(100)).max(200).optional(),
  /** Announcements (feed_<id>) and class cover alerts (transfer_...) shown in the same list. */
  itemKeys: z.array(z.string().regex(/^(feed|transfer)_[\w-]+$/).max(200)).max(500).optional(),
  all: z.boolean().optional(),
});

export const UnregisterTokenSchema = z.object({
  token: requiredText(500),
});

export const SendToUserSchema = z.object({
  userId: requiredText(100),
  title,
  body,
  type,
  priority,
  data,
});

export const SendBatchSchema = z.object({
  recipientIds: idList(1000),
  title,
  body,
  type,
  priority,
  channel,
  data,
});

export const CampaignTargetSchema = z
  .object({
    userIds: z.array(z.string().min(1).max(100)).max(5000).optional(),
    roles: z.array(z.string().trim().min(1).max(50)).max(30).optional(),
    classSectionIds: z.array(z.string().min(1).max(100)).max(500).optional(),
    allUsers: z.boolean().optional(),
  })
  .refine(
    (t) => t.allUsers === true || !!t.userIds?.length || !!t.roles?.length || !!t.classSectionIds?.length,
    'target must select allUsers, userIds, roles or classSectionIds'
  );

export const CreateCampaignSchema = z.object({
  title,
  body,
  type,
  priority,
  channel,
  target: CampaignTargetSchema,
  scheduledAt: z
    .string()
    .refine((v) => !Number.isNaN(Date.parse(v)), 'scheduledAt must be an ISO date-time')
    .optional(),
});

export const UpsertTemplateSchema = z.object({
  type: z.string().trim().min(1, 'is required').max(50),
  channel: z.enum(['push', 'in_app', 'sms', 'email']).optional().default('push'),
  titleTemplate: requiredText(300),
  bodyTemplate: requiredText(5000),
  locale: z.string().trim().min(2).max(10).optional().default('en'),
  isActive: z.boolean().optional().default(true),
});
