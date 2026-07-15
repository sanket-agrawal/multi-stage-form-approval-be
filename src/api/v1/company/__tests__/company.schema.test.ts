import {
  updateCompanySchema,
  inviteMemberSchema,
  acceptInviteSchema,
  updateMemberRoleSchema,
  paginationSchema,
} from "../company.schema";

describe("company.schema", () => {
  // -------------------------------------------------------------------------
  // updateCompanySchema
  // -------------------------------------------------------------------------
  describe("updateCompanySchema", () => {
    it("should accept valid name only", () => {
      const result = updateCompanySchema.safeParse({ name: "Acme Corp" });
      expect(result.success).toBe(true);
    });

    it("should accept valid logoUrl only", () => {
      const result = updateCompanySchema.safeParse({ logoUrl: "https://example.com/logo.png" });
      expect(result.success).toBe(true);
    });

    it("should accept valid customEmailDomain only", () => {
      const result = updateCompanySchema.safeParse({ customEmailDomain: "acme.com" });
      expect(result.success).toBe(true);
    });

    it("should accept all fields together", () => {
      const result = updateCompanySchema.safeParse({
        name: "Acme Corp",
        logoUrl: "https://example.com/logo.png",
        customEmailDomain: "acme.com",
      });
      expect(result.success).toBe(true);
    });

    it("should reject empty object (no fields provided)", () => {
      const result = updateCompanySchema.safeParse({});
      expect(result.success).toBe(false);
    });

    it("should reject unknown fields in strict mode", () => {
      const result = updateCompanySchema.safeParse({ name: "Acme", unknownField: "test" });
      expect(result.success).toBe(false);
    });

    it("should reject invalid logoUrl", () => {
      const result = updateCompanySchema.safeParse({ logoUrl: "not-a-url" });
      expect(result.success).toBe(false);
    });

    it("should reject invalid customEmailDomain format", () => {
      const result = updateCompanySchema.safeParse({ customEmailDomain: "invalid" });
      expect(result.success).toBe(false);
    });

    it("should reject domain that is too short", () => {
      const result = updateCompanySchema.safeParse({ customEmailDomain: "ab" });
      expect(result.success).toBe(false);
    });

    it("should strip HTML tags from name", () => {
      const result = updateCompanySchema.safeParse({ name: "<script>alert('xss')</script>Acme" });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.name).not.toContain("<script>");
      }
    });

    it("should reject empty name after sanitization", () => {
      const result = updateCompanySchema.safeParse({ name: "<script></script>" });
      expect(result.success).toBe(false);
    });
  });

  // -------------------------------------------------------------------------
  // inviteMemberSchema
  // -------------------------------------------------------------------------
  describe("inviteMemberSchema", () => {
    const validInvite = {
      email: "new@example.com",
      role: "MEMBER" as const,
      firstName: "Jane",
      lastName: "Doe",
    };

    it("should accept valid invite data", () => {
      const result = inviteMemberSchema.safeParse(validInvite);
      expect(result.success).toBe(true);
    });

    it("should lowercase and trim the email", () => {
      const result = inviteMemberSchema.safeParse({
        ...validInvite,
        email: "  NEW@Example.COM  ",
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.email).toBe("new@example.com");
      }
    });

    it("should accept MANAGER role", () => {
      const result = inviteMemberSchema.safeParse({ ...validInvite, role: "MANAGER" });
      expect(result.success).toBe(true);
    });

    it("should accept VIEWER role", () => {
      const result = inviteMemberSchema.safeParse({ ...validInvite, role: "VIEWER" });
      expect(result.success).toBe(true);
    });

    it("should reject ADMIN role (not assignable via invite)", () => {
      const result = inviteMemberSchema.safeParse({ ...validInvite, role: "ADMIN" });
      expect(result.success).toBe(false);
    });

    it("should reject SUPER_ADMIN role (not assignable via invite)", () => {
      const result = inviteMemberSchema.safeParse({ ...validInvite, role: "SUPER_ADMIN" });
      expect(result.success).toBe(false);
    });

    it("should reject invalid email", () => {
      const result = inviteMemberSchema.safeParse({ ...validInvite, email: "not-an-email" });
      expect(result.success).toBe(false);
    });

    it("should reject missing firstName", () => {
      const result = inviteMemberSchema.safeParse({
        email: "new@example.com",
        role: "MEMBER",
        lastName: "Doe",
      });
      expect(result.success).toBe(false);
    });

    it("should reject missing lastName", () => {
      const result = inviteMemberSchema.safeParse({
        email: "new@example.com",
        role: "MEMBER",
        firstName: "Jane",
      });
      expect(result.success).toBe(false);
    });

    it("should reject unknown fields in strict mode", () => {
      const result = inviteMemberSchema.safeParse({ ...validInvite, extra: "value" });
      expect(result.success).toBe(false);
    });

    it("should strip HTML from firstName and lastName", () => {
      const result = inviteMemberSchema.safeParse({
        ...validInvite,
        firstName: "<b>Jane</b>",
        lastName: "<i>Doe</i>",
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.firstName).toBe("Jane");
        expect(result.data.lastName).toBe("Doe");
      }
    });
  });

  // -------------------------------------------------------------------------
  // acceptInviteSchema
  // -------------------------------------------------------------------------
  describe("acceptInviteSchema", () => {
    const validAccept = {
      token: "some-jwt-token",
      password: "Password1!",
      firstName: "Jane",
      lastName: "Doe",
    };

    it("should accept valid accept data", () => {
      const result = acceptInviteSchema.safeParse(validAccept);
      expect(result.success).toBe(true);
    });

    it("should reject missing token", () => {
      const { token: _token, ...rest } = validAccept;
      const result = acceptInviteSchema.safeParse(rest);
      expect(result.success).toBe(false);
    });

    it("should reject empty token", () => {
      const result = acceptInviteSchema.safeParse({ ...validAccept, token: "" });
      expect(result.success).toBe(false);
    });

    it("should reject password shorter than 8 chars", () => {
      const result = acceptInviteSchema.safeParse({ ...validAccept, password: "Pw1!" });
      expect(result.success).toBe(false);
    });

    it("should reject password without uppercase", () => {
      const result = acceptInviteSchema.safeParse({ ...validAccept, password: "password1!" });
      expect(result.success).toBe(false);
    });

    it("should reject password without digit", () => {
      const result = acceptInviteSchema.safeParse({ ...validAccept, password: "Password!" });
      expect(result.success).toBe(false);
    });

    it("should reject password without special character", () => {
      const result = acceptInviteSchema.safeParse({ ...validAccept, password: "Password1" });
      expect(result.success).toBe(false);
    });

    it("should reject unknown fields in strict mode", () => {
      const result = acceptInviteSchema.safeParse({ ...validAccept, extra: "value" });
      expect(result.success).toBe(false);
    });
  });

  // -------------------------------------------------------------------------
  // updateMemberRoleSchema
  // -------------------------------------------------------------------------
  describe("updateMemberRoleSchema", () => {
    it("should accept MEMBER role", () => {
      const result = updateMemberRoleSchema.safeParse({ role: "MEMBER" });
      expect(result.success).toBe(true);
    });

    it("should accept MANAGER role", () => {
      const result = updateMemberRoleSchema.safeParse({ role: "MANAGER" });
      expect(result.success).toBe(true);
    });

    it("should accept VIEWER role", () => {
      const result = updateMemberRoleSchema.safeParse({ role: "VIEWER" });
      expect(result.success).toBe(true);
    });

    it("should reject ADMIN role (not assignable)", () => {
      const result = updateMemberRoleSchema.safeParse({ role: "ADMIN" });
      expect(result.success).toBe(false);
    });

    it("should reject SUPER_ADMIN role (not assignable)", () => {
      const result = updateMemberRoleSchema.safeParse({ role: "SUPER_ADMIN" });
      expect(result.success).toBe(false);
    });

    it("should reject invalid role string", () => {
      const result = updateMemberRoleSchema.safeParse({ role: "UNKNOWN" });
      expect(result.success).toBe(false);
    });

    it("should reject unknown fields in strict mode", () => {
      const result = updateMemberRoleSchema.safeParse({ role: "MEMBER", extra: true });
      expect(result.success).toBe(false);
    });
  });

  // -------------------------------------------------------------------------
  // paginationSchema
  // -------------------------------------------------------------------------
  describe("paginationSchema", () => {
    it("should accept valid page and limit", () => {
      const result = paginationSchema.safeParse({ page: "2", limit: "10" });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.page).toBe(2);
        expect(result.data.limit).toBe(10);
      }
    });

    it("should default page to 1 and limit to 20", () => {
      const result = paginationSchema.safeParse({});
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.page).toBe(1);
        expect(result.data.limit).toBe(20);
      }
    });

    it("should coerce string numbers to integers", () => {
      const result = paginationSchema.safeParse({ page: "3", limit: "50" });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(typeof result.data.page).toBe("number");
        expect(typeof result.data.limit).toBe("number");
      }
    });

    it("should reject negative page", () => {
      const result = paginationSchema.safeParse({ page: "-1" });
      expect(result.success).toBe(false);
    });

    it("should reject zero page", () => {
      const result = paginationSchema.safeParse({ page: "0" });
      expect(result.success).toBe(false);
    });

    it("should reject limit exceeding 100", () => {
      const result = paginationSchema.safeParse({ limit: "101" });
      expect(result.success).toBe(false);
    });

    it("should reject non-integer page", () => {
      const result = paginationSchema.safeParse({ page: "1.5" });
      expect(result.success).toBe(false);
    });
  });
});
