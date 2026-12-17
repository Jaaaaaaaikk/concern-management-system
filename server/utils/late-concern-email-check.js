import db from './db.js'
import { sendConcernLateEmail } from './concern-email.js'

const LATE_EMAIL_ELIGIBILITY = `
  c.deleted_at IS NULL
  AND c.created_at <= DATE_SUB(NOW(), INTERVAL 30 MINUTE)
  AND c.late_email_sent_at IS NULL
  AND (
    c.late_email_claimed_at IS NULL
    OR c.late_email_claimed_at < DATE_SUB(NOW(), INTERVAL 10 MINUTE)
  )
  AND NOT EXISTS (
    SELECT 1
    FROM concern_status_history timely_status
    INNER JOIN users timely_status_user
      ON timely_status_user.id = timely_status.changed_by
    WHERE timely_status.concern_id = c.id
      AND timely_status.new_status <> 'pending'
      AND timely_status_user.organization_id = c.assigned_organization_id
      AND timely_status.created_at <= DATE_ADD(c.created_at, INTERVAL 30 MINUTE)
  )
  AND NOT EXISTS (
    SELECT 1
    FROM concern_comments timely_comment
    INNER JOIN users timely_comment_user
      ON timely_comment_user.id = timely_comment.user_id
    WHERE timely_comment.concern_id = c.id
      AND timely_comment_user.organization_id = c.assigned_organization_id
      AND timely_comment.created_at <= DATE_ADD(c.created_at, INTERVAL 30 MINUTE)
  )
  AND (
    EXISTS (
      SELECT 1
      FROM concern_status_history late_status
      INNER JOIN users late_status_user
        ON late_status_user.id = late_status.changed_by
      WHERE late_status.concern_id = c.id
        AND late_status.new_status <> 'pending'
        AND late_status_user.organization_id = c.assigned_organization_id
        AND late_status.created_at > DATE_ADD(c.created_at, INTERVAL 30 MINUTE)
    )
    OR EXISTS (
      SELECT 1
      FROM concern_comments late_comment
      INNER JOIN users late_comment_user
        ON late_comment_user.id = late_comment.user_id
      WHERE late_comment.concern_id = c.id
        AND late_comment_user.organization_id = c.assigned_organization_id
        AND late_comment.created_at > DATE_ADD(c.created_at, INTERVAL 30 MINUTE)
    )
    OR (
      c.status = 'pending'
      AND NOT EXISTS (
        SELECT 1
        FROM concern_status_history any_status
        INNER JOIN users any_status_user
          ON any_status_user.id = any_status.changed_by
        WHERE any_status.concern_id = c.id
          AND any_status.new_status <> 'pending'
          AND any_status_user.organization_id = c.assigned_organization_id
      )
      AND NOT EXISTS (
        SELECT 1
        FROM concern_comments any_comment
        INNER JOIN users any_comment_user
          ON any_comment_user.id = any_comment.user_id
        WHERE any_comment.concern_id = c.id
          AND any_comment_user.organization_id = c.assigned_organization_id
      )
    )
  )
`

/**
 * Sends a single late-response notification per concern. Claim timestamps let
 * multiple app workers coordinate and allow a crashed/failed claim to be retried.
 */
export async function checkLateConcernEmails() {
  const [concerns] = await db.query(
    `
      SELECT
        c.id,
        c.concern_number,
        c.title,
        c.description,
        c.priority,
        c.created_at,
        assigned_org.name AS organization_name
      FROM concerns c
      INNER JOIN organizations assigned_org
        ON assigned_org.id = c.assigned_organization_id
      WHERE ${LATE_EMAIL_ELIGIBILITY}
      ORDER BY c.created_at ASC
      LIMIT 50
    `
  )

  let sentCount = 0

  for (const concern of concerns) {
    const [claimResult] = await db.query(
      `
        UPDATE concerns AS c
        SET late_email_claimed_at = NOW()
        WHERE c.id = ?
          AND ${LATE_EMAIL_ELIGIBILITY}
      `,
      [concern.id]
    )

    if (claimResult.affectedRows !== 1) continue

    try {
      const sent = await sendConcernLateEmail({
        concernNumber: concern.concern_number,
        title: concern.title,
        description: concern.description,
        priority: concern.priority,
        organizationName: concern.organization_name,
        createdAt: concern.created_at
      })

      if (!sent) {
        await db.query(
          'UPDATE concerns SET late_email_claimed_at = NULL WHERE id = ? AND late_email_sent_at IS NULL',
          [concern.id]
        )
        continue
      }

      await db.query(
        'UPDATE concerns SET late_email_sent_at = NOW(), late_email_claimed_at = NULL WHERE id = ? AND late_email_sent_at IS NULL',
        [concern.id]
      )
      sentCount += 1
    } catch (error) {
      await db.query(
        'UPDATE concerns SET late_email_claimed_at = NULL WHERE id = ? AND late_email_sent_at IS NULL',
        [concern.id]
      )
      console.error(`Failed to send late notification for ${concern.concern_number}:`, error)
    }
  }

  return sentCount
}
