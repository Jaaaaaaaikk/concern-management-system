import crypto from "node:crypto";
import path from "node:path";
import db from "../../../utils/db.js";
import { requireAuth } from "../../../utils/require-auth.js";

import { removeConcernUpload, saveConcernUpload } from "../../../utils/concern-uploads.js";
import { readLimitedMultipartFormData } from "../../../utils/multipart-limits.js";
import {
  formatActorDisplayName,
  notifyConcernParticipants,
} from "../../../utils/notifications.js";

export default defineEventHandler(async (event) => {
  const currentUser = await requireAuth(event);

  const concernId = Number(getRouterParam(event, "id"));

  if (!concernId || Number.isNaN(concernId)) {
    throw createError({
      statusCode: 400,
      statusMessage: "Invalid concern ID.",
    });
  }

  /*
   * Read multipart form data.
   *
   * This allows the comment to contain:
   * - text only
   * - images only
   * - text + multiple images
   */
  const formData = await readLimitedMultipartFormData(event);

  if (!formData) {
    throw createError({
      statusCode: 400,
      statusMessage: "Invalid form data.",
    });
  }

  const commentField = formData.find((field) => field.name === "comment");

  const comment = commentField?.data?.toString()?.trim() || "";

  /*
   * Get concern.
   *
   * We need both the creator's organization and
   * the assigned organization for comment permissions.
   */
  const [concernRows] = await db.query(
    `
      SELECT
          c.id,
          c.concern_number,
          c.created_by,
          c.assigned_organization_id,
          c.status,
          c.deleted_at,
          creator.organization_id AS creator_organization_id
      FROM concerns c
      LEFT JOIN users creator
          ON creator.id = c.created_by
      WHERE c.id = ?
      LIMIT 1
    `,
    [concernId],
  );

  if (concernRows.length === 0) {
    throw createError({
      statusCode: 404,
      statusMessage: "Concern not found.",
    });
  }

  const concern = concernRows[0];

  if (concern.deleted_at) {
    throw createError({
      statusCode: 403,
      statusMessage: "Comments cannot be added to a trashed concern.",
    });
  }

  /*
   * A concern is only completed for commenting when:
   *
   * - closed
   * - cancelled
   *
   * Resolved concerns are still commentable because
   * the creator organization may still need to discuss
   * the resolution before the concern is closed.
   */
  if (concern.status === "closed" || concern.status === "cancelled") {
    throw createError({
      statusCode: 403,
      statusMessage:
        "Comments cannot be added because this concern is already completed.",
    });
  }

  /*
   * Determine organization membership.
   */
  const currentOrganizationId =
    currentUser.organization_id != null
      ? Number(currentUser.organization_id)
      : null;

  const creatorOrganizationId =
    concern.creator_organization_id != null
      ? Number(concern.creator_organization_id)
      : null;

  const assignedOrganizationId =
    concern.assigned_organization_id != null
      ? Number(concern.assigned_organization_id)
      : null;

  /*
   * Permission rules:
   *
   * Superadmin:
   * - Can comment on any concern.
   *
   * Creator organization:
   * - Admin can comment.
   * - User can comment.
   *
   * Assigned organization:
   * - Admin can comment.
   * - User can comment.
   *
   * The user does NOT need to be the original creator.
   */
  const isGlobalCommenter = ["superadmin", "system_admin", "system_monitor"].includes(currentUser.role_name);

  const isCreatorOrganizationMember =
    currentOrganizationId !== null &&
    creatorOrganizationId !== null &&
    currentOrganizationId === creatorOrganizationId &&
    ["concern_handler", "requestor"].includes(currentUser.role_name);

  const isAssignedOrganizationMember =
    currentOrganizationId !== null &&
    assignedOrganizationId !== null &&
    currentOrganizationId === assignedOrganizationId &&
    ["concern_handler", "requestor"].includes(currentUser.role_name);

  const canComment =
    isGlobalCommenter || isCreatorOrganizationMember || isAssignedOrganizationMember;

  if (!canComment) {
    throw createError({
      statusCode: 403,
      statusMessage: "You do not have permission to comment on this concern.",
    });
  }

  /*
   * Get uploaded image files.
   */
  const imageFiles = formData.filter(
    (field) => field.name === "attachments" && field.filename && field.data,
  );

  /*
   * Require either text or at least one image.
   */
  if (!comment && imageFiles.length === 0) {
    throw createError({
      statusCode: 400,
      statusMessage: "Comment or attachment is required.",
    });
  }

  /*
   * Validate every image before database or filesystem changes.
   */
  const allowedTypes = ["image/jpeg", "image/png", "image/gif", "image/webp"];
  const maxFileSize = 5 * 1024 * 1024;

  for (const file of imageFiles) {
    if (!allowedTypes.includes(file.type)) {
      throw createError({
        statusCode: 400,
        statusMessage: `Invalid image type: ${file.filename}`,
      });
    }

    if (file.data.length > maxFileSize) {
      throw createError({
        statusCode: 400,
        statusMessage: `Image is too large: ${file.filename}. Maximum size is 5 MB.`,
      });
    }
  }

  const connection = await db.getConnection();
  const savedFilePaths = [];
  const savedAttachments = [];
  let commentId;

  try {
    await connection.beginTransaction();

    const [result] = await connection.query(
      `
        INSERT INTO concern_comments (
            concern_id,
            user_id,
            comment
        )
        VALUES (?, ?, ?)
      `,
      [concernId, currentUser.id, comment],
    );
    commentId = result.insertId;

    for (const file of imageFiles) {
      const extensionByType = {
        "image/jpeg": ".jpg",
        "image/png": ".png",
        "image/gif": ".gif",
        "image/webp": ".webp",
      };
      const originalName = path.basename(String(file.filename || "image"));
      const uniqueName = `comment-${commentId}-${crypto.randomBytes(16).toString("hex")}${extensionByType[file.type]}`;

      await saveConcernUpload(uniqueName, file.data);
      const databasePath = `/uploads/concerns/${uniqueName}`;
      savedFilePaths.push(databasePath);

      const [attachmentResult] = await connection.query(
        `
          INSERT INTO concern_attachments (
              concern_id,
              comment_id,
              uploaded_by,
              file_name,
              file_path,
              file_type,
              file_size
          )
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `,
        [concernId, commentId, currentUser.id, originalName, databasePath, file.type, file.data.length],
      );

      savedAttachments.push({
        id: attachmentResult.insertId,
        file_name: originalName,
        file_path: `/api/concerns/${concernId}/attachments/${attachmentResult.insertId}`,
        file_type: file.type,
        file_size: file.data.length,
      });
    }

    await notifyConcernParticipants(connection, {
      concernId,
      actorUserId: currentUser.id,
      eventType: "concern_comment_added",
      title: "New concern comment",
      message: `${formatActorDisplayName(currentUser)} added a comment to ${concern.concern_number}.`
    });

    await connection.commit();
  } catch (error) {
    try {
      await connection.rollback();
    } catch (rollbackError) {
      console.error("Failed to roll back comment upload transaction:", rollbackError);
    }

    for (const filePath of savedFilePaths) {
      try {
        await removeConcernUpload(filePath);
      } catch (cleanupError) {
        console.error("Failed to remove comment attachment after rollback:", cleanupError);
      }
    }

    console.error("Failed to save concern comment:", error);
    throw createError({ statusCode: 500, statusMessage: "Failed to save the comment and attachments." });
  } finally {
    connection.release();
  }

  return {
    success: true,
    message: "Comment added successfully.",
    commentId,
    attachments: savedAttachments,
  };
});
