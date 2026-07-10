import { generateInviteEmail, type InviteEmailData } from "../invite";

describe("invite email template", () => {
  const baseData: InviteEmailData = {
    companyName: "Acme Corp",
    inviterEmail: "admin@acme.com",
    role: "Member",
    acceptUrl: "https://app.formflow.io/invite/accept?token=abc123",
  };

  describe("generateInviteEmail", () => {
    it("should return both html and text content", () => {
      const result = generateInviteEmail(baseData);

      expect(result).toHaveProperty("html");
      expect(result).toHaveProperty("text");
      expect(typeof result.html).toBe("string");
      expect(typeof result.text).toBe("string");
    });

    it("should include company name in HTML", () => {
      const result = generateInviteEmail(baseData);

      expect(result.html).toContain("Acme Corp");
    });

    it("should include company name in plain text", () => {
      const result = generateInviteEmail(baseData);

      expect(result.text).toContain("Acme Corp");
    });

    it("should include inviter email in HTML", () => {
      const result = generateInviteEmail(baseData);

      expect(result.html).toContain("admin@acme.com");
    });

    it("should include inviter email in plain text", () => {
      const result = generateInviteEmail(baseData);

      expect(result.text).toContain("admin@acme.com");
    });

    it("should include accept URL in HTML as a clickable link", () => {
      const result = generateInviteEmail(baseData);

      expect(result.html).toContain('href="https://app.formflow.io/invite/accept?token=abc123"');
    });

    it("should include accept URL in plain text", () => {
      const result = generateInviteEmail(baseData);

      expect(result.text).toContain("https://app.formflow.io/invite/accept?token=abc123");
    });

    it("should include role in HTML (formatted)", () => {
      const result = generateInviteEmail(baseData);

      expect(result.html).toContain("Member");
    });

    it("should include role in plain text", () => {
      const result = generateInviteEmail(baseData);

      expect(result.text).toContain("Member");
    });

    it("should include 48-hour expiry notice in HTML", () => {
      const result = generateInviteEmail(baseData);

      expect(result.html).toContain("48 hours");
    });

    it("should include 48-hour expiry notice in plain text", () => {
      const result = generateInviteEmail(baseData);

      expect(result.text).toContain("48 hours");
    });

    it("should include 'You\\'re Invited' heading in HTML", () => {
      const result = generateInviteEmail(baseData);

      expect(result.html).toContain("You're Invited");
    });

    it("should have valid HTML structure with DOCTYPE", () => {
      const result = generateInviteEmail(baseData);

      expect(result.html).toContain("<!DOCTYPE html>");
      expect(result.html).toContain("<html");
      expect(result.html).toContain("</html>");
    });

    it("should have viewport meta tag for responsive design", () => {
      const result = generateInviteEmail(baseData);

      expect(result.html).toContain('name="viewport"');
      expect(result.html).toContain("width=device-width");
    });

    it("should include inline styles for email compatibility", () => {
      const result = generateInviteEmail(baseData);

      // Check for inline styles (not external stylesheets)
      expect(result.html).toContain('style="');
      expect(result.html).not.toContain("<link rel=\"stylesheet\"");
    });

    it("should include a CTA button with accept URL", () => {
      const result = generateInviteEmail(baseData);

      // Button should be a link styled as button
      expect(result.html).toContain("Accept Invitation");
      expect(result.html).toContain('href="https://app.formflow.io/invite/accept?token=abc123"');
    });

    it("should include fallback URL text for copy-paste", () => {
      const result = generateInviteEmail(baseData);

      // Should have a visible URL for users who can't click the button
      expect(result.html).toContain("copy and paste this URL");
    });

    it("should include safety notice for unexpected invites", () => {
      const result = generateInviteEmail(baseData);

      expect(result.html).toContain("safely ignore this email");
      expect(result.text).toContain("safely ignore this email");
    });

    it("should format role with capital first letter in the email", () => {
      const result = generateInviteEmail({
        ...baseData,
        role: "manager",
      });

      expect(result.html).toContain("Manager");
    });

    it("should handle special characters in company name", () => {
      const result = generateInviteEmail({
        ...baseData,
        companyName: "O'Brien & Associates",
      });

      expect(result.html).toContain("O'Brien & Associates");
      expect(result.text).toContain("O'Brien & Associates");
    });

    it("should handle URL-encoded characters in accept URL", () => {
      const encodedUrl = "https://app.formflow.io/invite/accept?token=abc%20123&ref=test";
      const result = generateInviteEmail({
        ...baseData,
        acceptUrl: encodedUrl,
      });

      expect(result.html).toContain(encodedUrl);
      expect(result.text).toContain(encodedUrl);
    });
  });
});
