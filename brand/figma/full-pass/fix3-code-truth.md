# Fixer follow-up (3 screens) — code truth, verified at f74eaa08 (PR #283)
# Repo: chemisttasker11-ezy/ChemistTasker-Ezy1, SHA f74eaa08db4fa1a8429b98ff9f7ce35780bd9214
# All reads via GitHub reviewed read tools (get_file_contents / search_code) at the full SHA.

## P06 — wrapper frontend_web/landing_next/app/(public)/pricing/page.tsx
# <PublicHero title="A little clarity. A better plan." description="Explore the pricing options for your pharmacy and choose the right fit."/>
# <PublicEntry page="PricingPage"/>
# Metadata title/description match the same two strings.

## PublicHero — frontend_web/landing_next/public/hero.tsx
# function PublicHero({title,description,board}) — board undefined on pricing routes.
# Renders: <p class="eyebrow">PEOPLE. PHARMACY. POSSIBILITY.</p><h1>{title}</h1><p class="public-intro">{description}</p>
# NO buttons when board is undefined. (board='shifts'|'talent' adds benefits + art — not used here.)

## P06 Vite page — frontend_web/landing_next/migrated/pages/PricingPage.tsx
# Section head (already drawn in Figma as "Section head"): Chip "Simple choices",
# H2 "Choose how your pharmacy uses ChemistTasker.",
# sub "Start without a monthly subscription, reduce public shift fulfillment fees with an owner subscription, or talk to us about an organisation rollout. Pharmacy staff use ChemistTasker for free."
# Hero goes ABOVE this section head.

## P07 — wrapper frontend_web/landing_next/app/(public)/pricing/organization/page.tsx
# <PublicHero title="Your organisation. Connected." description="Bring your pharmacies, people and everyday operations together."/>
# NOTE: this wrapper PublicHero exists in code but is OUTSIDE the bounded §13.2 scope
# (senior reviewer specified only the Vite hero card for P07). Flag for re-reviewer/coordinator.

## P07 Vite hero — frontend_web/landing_next/migrated/pages/OrganizationPricingPage.tsx
# Dark gradient card: background radial-gradient(circle at 82% 25%, rgba(0,189,210,.24), transparent 30%),
#   linear-gradient(135deg,#061B54 0%,#5222B8 58%,#B30FA4 100%); borderRadius 4; color #fff; maxWidth 780 stack.
# Chip label="Organisation plans" (bg rgba(255,255,255,.15), color #fff)
# H2 (variant h2, xs 34 / md 50): "A larger pharmacy network needs a clearer operating model."
# Sub (rgba(255,255,255,.82), lineHeight 1.75, xs 15 / md 17):
#   "If your organisation manages multiple pharmacies, multiple admins or a larger staffing rollout, tell us how you operate. We will tailor the commercial setup around the product capabilities already available to your organisation."
# Button 1 (contained, color inherit, sx color #5222B8, scrolls to #organisation-enquiry):
#   "Ask about organisation pricing"
# Button 2 (outlined, color inherit, sx color #fff, border rgba(255,255,255,.45), navigate /pricing):
#   "Compare standard plans"
# Below hero: 3 feature-group cards (Centralized operations / Team coordination / Internal communication),
# then "What determines the plan?" box (verbatim paragraph — Eslam code-copy decision, do not reword),
# then PublicContactFormSection id="organisation-enquiry" title="Ask about organisation pricing".

## P42 — no-access state — frontend_web/landing_next/app/content/workspace.tsx (ContentWorkspace)
# if (!me || !Object.keys(me.areas).length) return <main class="ct-invite ct-card">
#   <p class="ct-eyebrow">ChemistTasker publishing</p>
#   <h1>Your publishing workspace</h1>
#   <p>Publishing requires an invitation and assigned responsibilities. Accept the invitation sent to your email or ask for your access to be reviewed.</p>
#   {error && <p class="ct-message" role="alert">{error}</p>}
#   {session.status === 'authenticated'
#     ? <><Link class="ct-button ct-primary" href={authDomain.accessRequestHref('/content')}>Request access</Link>
#         <p>Requesting access does not grant publishing responsibilities.</p></>
#     : <Link class="ct-button ct-primary" href="/community/sign-in?next=/content">Sign in</Link>}
# </main>
# Main state (already drawn): eyebrow "ChemistTasker publishing", H1 "A place for your perspective.",
# sub "Write, review, and share with the pharmacy community.", button "Visit the community" -> /hubs.
# Loading state (not drawn; transient): "Opening your publishing workspace…"
# So the no-access state carries BOTH affordances: "Request access" (signed-in branch) + "Sign in"
# (signed-out branch) + the note "Requesting access does not grant publishing responsibilities."
# The fixer's original claim of "Request access" was NOT invented — it is in code (authenticated branch).
# The senior reviewer's §13.3 ("Request access" / "Sign in") matches code exactly.
