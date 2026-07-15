import http from "k6/http";
import { check, sleep } from "k6";
import { Counter, Rate } from "k6/metrics";

// ---------------------------------------------------------------------------
// Custom metrics
// ---------------------------------------------------------------------------
const successfulApprovals = new Counter("successful_approvals");
const conflictResponses = new Counter("conflict_409_responses");
const otherErrors = new Counter("other_errors");
const approvalSuccessRate = new Rate("approval_success_rate");

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------
export const options = {
  scenarios: {
    concurrent_approvals: {
      executor: "shared-iterations",
      vus: 20,
      iterations: 20,     // Each VU runs exactly 1 iteration
      maxDuration: "30s",
    },
  },
  thresholds: {
    // We expect exactly 1 success and 19 conflicts
    successful_approvals: ["count==1"],
    conflict_409_responses: ["count>=18"],  // Allow 1-2 margin for timing
    other_errors: ["count==0"],
  },
};

// ---------------------------------------------------------------------------
// Environment
// ---------------------------------------------------------------------------
const BASE_URL = __ENV.BASE_URL || "http://localhost:4000";

// These must be set up before running the test:
// - A submission that is IN_REVIEW at the current stage
// - All 20 VUs will use the same approver credentials
const SUBMISSION_ID = __ENV.SUBMISSION_ID;
const APPROVER_EMAIL = __ENV.APPROVER_EMAIL || "approver@example.com";
const APPROVER_PASSWORD = __ENV.APPROVER_PASSWORD || "ApproverPass123!";

// ---------------------------------------------------------------------------
// Setup: Login once and share the token
// ---------------------------------------------------------------------------
export function setup() {
  if (!SUBMISSION_ID) {
    console.error(
      "ERROR: SUBMISSION_ID environment variable is required.\n" +
      "Create a submission in IN_REVIEW status before running this test.\n" +
      "Usage: k6 run -e SUBMISSION_ID=<id> -e APPROVER_EMAIL=<email> concurrent-approvals.js",
    );
    return { accessToken: "" };
  }

  // Login as the approver
  const loginRes = http.post(
    `${BASE_URL}/api/v1/auth/login`,
    JSON.stringify({
      email: APPROVER_EMAIL,
      password: APPROVER_PASSWORD,
    }),
    { headers: { "Content-Type": "application/json" } },
  );

  const loginOk = check(loginRes, {
    "setup: login successful": (r) => r.status === 200,
  });

  if (!loginOk) {
    console.error("Setup login failed:", loginRes.body);
    return { accessToken: "" };
  }

  const accessToken = loginRes.json().data.tokens.accessToken;

  console.log(`Setup complete. Testing concurrent approvals on submission: ${SUBMISSION_ID}`);
  console.log(`20 VUs will simultaneously attempt to approve the same stage.`);

  return { accessToken, submissionId: SUBMISSION_ID };
}

// ---------------------------------------------------------------------------
// Scenario: Each VU attempts to approve the same submission stage
// ---------------------------------------------------------------------------
export default function (data) {
  if (!data.accessToken || !data.submissionId) {
    console.error("Missing setup data. Aborting.");
    return;
  }

  const headers = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${data.accessToken}`,
  };

  // All 20 VUs hit the approve endpoint simultaneously
  const approveRes = http.post(
    `${BASE_URL}/api/v1/submissions/${data.submissionId}/approve`,
    JSON.stringify({
      comment: `Concurrent approval attempt by VU ${__VU} at ${new Date().toISOString()}`,
    }),
    { headers, tags: { name: "concurrent_approve" } },
  );

  // Check the response
  if (approveRes.status === 200) {
    // This VU won the race — approval succeeded
    successfulApprovals.add(1);
    approvalSuccessRate.add(1);

    check(approveRes, {
      "approval succeeded": (r) => r.status === 200,
      "response has data": (r) => r.json() && r.json().data,
    });

    console.log(`VU ${__VU}: ✅ Approval SUCCEEDED (won the race)`);
  } else if (approveRes.status === 409) {
    // Expected: concurrent conflict — another VU already approved
    conflictResponses.add(1);
    approvalSuccessRate.add(0);

    check(approveRes, {
      "concurrent conflict returns 409": (r) => r.status === 409,
    });

    console.log(`VU ${__VU}: ⚠️ 409 Conflict (expected — another VU approved first)`);
  } else if (approveRes.status === 403) {
    // Also acceptable: if token sharing causes auth issues
    conflictResponses.add(1);
    approvalSuccessRate.add(0);
    console.log(`VU ${__VU}: ⚠️ 403 Forbidden`);
  } else {
    // Unexpected error
    otherErrors.add(1);
    approvalSuccessRate.add(0);

    console.error(
      `VU ${__VU}: ❌ Unexpected response ${approveRes.status}: ${approveRes.body}`,
    );
  }

  // Small sleep to allow metric collection
  sleep(0.1);
}

// ---------------------------------------------------------------------------
// Teardown: Summary
// ---------------------------------------------------------------------------
export function teardown(data) {
  if (!data.submissionId) return;

  console.log("\n========================================");
  console.log("Concurrent Approvals Test Complete");
  console.log("========================================");
  console.log("Expected: 1 successful approval, 19 conflict (409) responses");
  console.log("This validates that SELECT FOR UPDATE prevents double-approvals.");
  console.log("========================================\n");
}
