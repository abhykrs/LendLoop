// Convex validates Clerk-issued JWTs against this issuer.
// Set CLERK_JWT_ISSUER_DOMAIN in the Convex dashboard / `npx convex env set`.
export default {
  providers: [
    {
      domain: process.env.CLERK_JWT_ISSUER_DOMAIN,
      applicationID: "convex",
    },
  ],
};
