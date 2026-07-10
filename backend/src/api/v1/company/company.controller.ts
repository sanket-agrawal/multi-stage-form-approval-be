import type { Request, Response } from "express";
import { prisma } from "@/infra/prisma";
import { successResponse, paginatedResponse } from "@/shared/utils/apiResponse";
import * as companyService from "./company.service";
import type {
  UpdateCompanyInput,
  InviteMemberInput,
  AcceptInviteInput,
  UpdateMemberRoleInput,
  PaginationInput,
} from "./company.schema";

// ---------------------------------------------------------------------------
// GET /api/v1/company
// ---------------------------------------------------------------------------

/**
 * Get the authenticated user's company details.
 */
export async function getCompany(req: Request, res: Response): Promise<void> {
  const { companyId } = req.user!;
  const company = await companyService.getCompany(companyId);

  successResponse(res, company, "Company retrieved successfully");
}

// ---------------------------------------------------------------------------
// PATCH /api/v1/company
// ---------------------------------------------------------------------------

/**
 * Update company settings (name, logo, custom email domain).
 */
export async function updateCompany(req: Request, res: Response): Promise<void> {
  const { companyId } = req.user!;
  const data = req.body as UpdateCompanyInput;

  const company = await companyService.updateCompany(companyId, data);

  successResponse(res, company, "Company updated successfully");
}

// ---------------------------------------------------------------------------
// POST /api/v1/company/invite
// ---------------------------------------------------------------------------

/**
 * Invite a new member to the company.
 */
export async function inviteMember(req: Request, res: Response): Promise<void> {
  const { companyId, userId } = req.user!;
  const data = req.body as InviteMemberInput;

  // Resolve inviter's email for the invite template
  const inviter = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true },
  });

  const inviterEmail = inviter?.email ?? "admin@company.com";

  const invite = await companyService.inviteMember(companyId, inviterEmail, data);

  successResponse(res, invite, "Invitation sent successfully", 201);
}

// ---------------------------------------------------------------------------
// POST /api/v1/company/invite/accept
// ---------------------------------------------------------------------------

/**
 * Accept an invitation (public, token-gated).
 */
export async function acceptInvite(req: Request, res: Response): Promise<void> {
  const data = req.body as AcceptInviteInput;
  const result = await companyService.acceptInvite(data);

  successResponse(res, result, "Invitation accepted successfully", 201);
}

// ---------------------------------------------------------------------------
// GET /api/v1/company/members
// ---------------------------------------------------------------------------

/**
 * List company members with pagination.
 */
export async function getMembers(req: Request, res: Response): Promise<void> {
  const { companyId } = req.user!;
  const { page, limit } = req.query as unknown as PaginationInput;

  const { members, total } = await companyService.getMembers(
    companyId,
    page,
    limit,
  );

  paginatedResponse(res, members, { page, limit, total }, "Members retrieved successfully");
}

// ---------------------------------------------------------------------------
// PATCH /api/v1/company/members/:userId/role
// ---------------------------------------------------------------------------

/**
 * Update a member's role.
 */
export async function updateMemberRole(req: Request, res: Response): Promise<void> {
  const { companyId } = req.user!;
  const targetUserId = req.params["userId"] as string;
  const data = req.body as UpdateMemberRoleInput;

  const member = await companyService.updateMemberRole(companyId, targetUserId, data);

  successResponse(res, member, "Member role updated successfully");
}

// ---------------------------------------------------------------------------
// DELETE /api/v1/company/members/:userId
// ---------------------------------------------------------------------------

/**
 * Remove (deactivate) a member from the company.
 */
export async function removeMember(req: Request, res: Response): Promise<void> {
  const { companyId } = req.user!;
  const targetUserId = req.params["userId"] as string;

  const member = await companyService.removeMember(companyId, targetUserId);

  successResponse(res, member, "Member removed successfully");
}
