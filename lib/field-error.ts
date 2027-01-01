/** A problem with one field of the model's reply. The message goes back to the model and, if it fails again, to the screen. */
export class FieldError extends Error {
  constructor(public field: string, message: string, public returned?: unknown) { super(message); }
}
