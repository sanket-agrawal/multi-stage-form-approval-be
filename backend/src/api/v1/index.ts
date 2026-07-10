import { Router } from "express";
import healthRoutes from "./health/health.routes";
import authRoutes from "./auth/auth.routes";
import companyRoutes from "./company/company.routes";
import formsRoutes from "./forms/forms.routes";
import submissionsRoutes from "./submissions/submissions.routes";
import deadLettersRoutes from "./admin/deadLetters.routes";
import filesRoutes from "./files/files.routes";
import billingRoutes from "./billing/billing.routes";
import analyticsRoutes from "./analytics/analytics.routes";

const v1Router = Router();

v1Router.use(healthRoutes);
v1Router.use("/auth", authRoutes);
v1Router.use("/company", companyRoutes);
v1Router.use("/forms", formsRoutes);
v1Router.use("/submissions", submissionsRoutes);
v1Router.use("/admin/dead-letters", deadLettersRoutes);
v1Router.use("/files", filesRoutes);
v1Router.use("/billing", billingRoutes);
v1Router.use("/analytics", analyticsRoutes);

export default v1Router;
