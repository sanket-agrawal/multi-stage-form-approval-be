// ---------------------------------------------------------------------------
// Form Schema Types — Strict definitions for form fields and stages.
// Used across validation, storage, and rendering.
// ---------------------------------------------------------------------------

/**
 * Supported field types for form fields.
 */
export type FieldType =
  | "text"
  | "textarea"
  | "number"
  | "email"
  | "date"
  | "dropdown"
  | "file";

/**
 * Configuration for file upload fields.
 */
export interface FileConfig {
  /** Maximum file size in megabytes (max 10). */
  maxSizeMB: number;
  /** Allowed file extensions, e.g. ['pdf', 'jpg', 'png']. */
  allowedTypes: string[];
}

/**
 * A single form field definition.
 */
export interface FormField {
  /** Unique identifier (cuid), generated server-side. */
  id: string;
  /** Human-readable label (max 100 chars). */
  label: string;
  /** The field type. */
  type: FieldType;
  /** Whether this field is required for submission. */
  required: boolean;
  /** Placeholder text displayed in the input. */
  placeholder?: string;
  /** Help text shown below the field. */
  helpText?: string;
  /** Options array — only for dropdown fields (min 2, max 20 items). */
  options?: string[];
  /** File upload config — only for file fields. */
  fileConfig?: FileConfig;
  /** Display order (1-based). */
  order: number;
}

/**
 * Approval stage configuration within a form.
 */
export interface StageConfig {
  /** Unique identifier (cuid). */
  id: string;
  /** Stage name / label. */
  name: string;
  /** 1-based ordering, no gaps. */
  order: number;
  /** The userId of the approver — must be a valid User in the same company. */
  approverId: string;
}

/**
 * Complete form definition — stored as JSON snapshot in the DB.
 */
export interface FormDefinition {
  fields: FormField[];
  stages: StageConfig[];
}
