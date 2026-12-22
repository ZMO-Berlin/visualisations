/**
 * Central error log: explicit `handleError` calls, plus the two global failure
 * channels (`error`, `unhandledrejection`). What the reader is told is decided
 * where the failure happens; this only makes sure none passes unrecorded.
 */
export class ErrorManager {
    constructor() {
        this.onWindowError = event => this.handleError(event.error, { source: 'window.error' });
        this.onRejection = event => this.handleError(event.reason, { source: 'unhandledrejection' });
        window.addEventListener('error', this.onWindowError);
        window.addEventListener('unhandledrejection', this.onRejection);
    }

    /** @param {unknown} error Any thrown value, not necessarily an `Error`. */
    handleError(error, context = {}) {
        console.error('[ZMO]', error ?? 'An unknown error occurred', context);
    }

    destroy() {
        window.removeEventListener('error', this.onWindowError);
        window.removeEventListener('unhandledrejection', this.onRejection);
    }
}
