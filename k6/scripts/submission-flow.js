import http from "k6/http";
import { check, sleep, group } from "k6";
import { Rate, Trend } from "k6/metrics";

// ---------------------------------------------------------------------------
// Custom metrics
// ---------------------------------------------------------------------------
const errorRate = new Rate("errors");
const loginDuration = new Trend("login_duration", true);
const listFormsDuration = new Trend("list_forms_duration", true);
const submitDuration = new Trend("submit_duration", true);
const statusCheckDuration = new Trend("status_check_duration", true);

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------
export const options = {
  stages: [
    { duration: "30s", target: 10 },   // Ramp up to 10 VUs
    { duration: "1m", target: 50 },    // Ramp up to 50 VUs
    { duration: "1m", target: 100 },   // Ramp up to 100 VUs
    { duration: "1m30s", target: 50 }, // Ramp down to 50 VUs
    { duration: "1m", target: 0 },     // Ramp down to 0
  ],
  thresholds: {
    http_req_duration: ["p(95)<500"],   // 95th percentile response time < 500ms
    errors: ["rate<0.01"],             // Error rate < 1%
    login_duration: ["p(95)<800"],
    list_forms_duration: ["p(95)<400"],
    submit_duration: ["p(95)<600"],
    status_check_duration: ["p(95)<300"],
  },
};

// ---------------------------------------------------------------------------
// Environment
// ---------------------------------------------------------------------------
const BASE_URL = __ENV.BASE_URL || "http://localhost:4000";
const TEST_EMAIL = __ENV.TEST_EMAIL || `loadtest_${__VU}@example.com`;
const TEST_PASSWORD = __ENV.TEST_PASSWORD || "LoadTest123!";

// Pre-registered test user credentials (must exist in the database)
const LOGIN_EMAIL = __ENV.LOGIN_EMAIL || "loadtest@example.com";
const LOGIN_PASSWORD = __ENV.LOGIN_PASSWORD || "LoadTestPassword123!";

// ---------------------------------------------------------------------------
// Scenario
// ---------------------------------------------------------------------------

export default function () {
  let accessToken = "";
  let formId = "";
  let submissionId = "";

  // Step 1: Login
  group("Login", () => {
    const loginRes = http.post(
      `${BASE_URL}/api/v1/auth/login`,
      JSON.stringify({
        email: LOGIN_EMAIL,
        password: LOGIN_PASSWORD,
      }),
      {
        headers: { "Content-Type": "application/json" },
        tags: { name: "login" },
      },
    );

    loginDuration.add(loginRes.timings.duration);

    const loginSuccess = check(loginRes, {
      "login status is 200": (r) => r.status === 200,
      "login returns access token": (r) => {
        const body = r.json();
        return body && body.data && body.data.tokens && body.data.tokens.accessToken;
      },
    });

    if (!loginSuccess) {
      errorRate.add(1);
      return;
    }

    errorRate.add(0);
    accessToken = loginRes.json().data.tokens.accessToken;
  });

  if (!accessToken) return;
  sleep(0.5);

  const authHeaders = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${accessToken}`,
  };

  // Step 2: List forms
  group("List Forms", () => {
    const formsRes = http.get(`${BASE_URL}/api/v1/forms?page=1&limit=10`, {
      headers: authHeaders,
      tags: { name: "list_forms" },
    });

    listFormsDuration.add(formsRes.timings.duration);

    const formsSuccess = check(formsRes, {
      "list forms status is 200": (r) => r.status === 200,
      "list forms returns data": (r) => {
        const body = r.json();
        return body && body.success === true;
      },
    });

    if (!formsSuccess) {
      errorRate.add(1);
      return;
    }

    errorRate.add(0);

    // Pick the first published form
    const body = formsRes.json();
    const forms = body.data?.forms || body.data || [];
    const publishedForm = forms.find((f) => f.status === "PUBLISHED");

    if (publishedForm) {
      formId = publishedForm.id;
    }
  });

  if (!formId) {
    sleep(1);
    return;
  }
  sleep(0.5);

  // Step 3: Get form detail to build submission data
  let fieldId = "";
  group("Get Form Detail", () => {
    const detailRes = http.get(`${BASE_URL}/api/v1/forms/${formId}`, {
      headers: authHeaders,
      tags: { name: "get_form" },
    });

    if (detailRes.status === 200) {
      const formData = detailRes.json().data;
      if (formData && formData.schema && formData.schema.fields && formData.schema.fields.length > 0) {
        fieldId = formData.schema.fields[0].id;
      }
    }
  });

  if (!fieldId) {
    sleep(1);
    return;
  }
  sleep(0.5);

  // Step 4: Submit form
  group("Submit Form", () => {
    const submitData = {};
    submitData[fieldId] = `Load test submission from VU ${__VU} at ${new Date().toISOString()}`;

    const submitRes = http.post(
      `${BASE_URL}/api/v1/submissions`,
      JSON.stringify({
        formId: formId,
        data: submitData,
      }),
      {
        headers: authHeaders,
        tags: { name: "submit_form" },
      },
    );

    submitDuration.add(submitRes.timings.duration);

    const submitSuccess = check(submitRes, {
      "submit status is 201": (r) => r.status === 201,
      "submit returns submission id": (r) => {
        const body = r.json();
        return body && body.data && body.data.id;
      },
    });

    if (!submitSuccess) {
      errorRate.add(1);
      return;
    }

    errorRate.add(0);
    submissionId = submitRes.json().data.id;
  });

  if (!submissionId) return;
  sleep(0.5);

  // Step 5: Check submission status
  group("Check Submission Status", () => {
    const statusRes = http.get(
      `${BASE_URL}/api/v1/submissions/${submissionId}`,
      {
        headers: authHeaders,
        tags: { name: "check_status" },
      },
    );

    statusCheckDuration.add(statusRes.timings.duration);

    const statusSuccess = check(statusRes, {
      "status check returns 200": (r) => r.status === 200,
      "submission has correct status": (r) => {
        const body = r.json();
        return body && body.data && ["PENDING", "IN_REVIEW", "COMPLETED"].includes(body.data.status);
      },
    });

    errorRate.add(statusSuccess ? 0 : 1);
  });

  sleep(1);
}
