# Design

Enforce password verification and Vonage Verify challenges at the API boundary; issue a short-lived secure HttpOnly session. Bundle no provider secrets. Test the distinction between initial sign-in and access to explicitly saved offline tours.

## Integration

tour-contract. Use the versioned example tour for integration. Document any contract change with a fixture in the same PR.
