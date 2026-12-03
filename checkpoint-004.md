base 3a20cda85026d9940505b4589e3ba1231c405126
commit 4370549852ce9b2ec163840710755a660020f410
tree c5e371d0234824bb2032db894d7e9fdf2f92ac24
J12 follow-up found from running J04 in Chromium: an incomplete saved-alert-preference response used to crash the whole settings route. One shared transport response boundary rejects invalid data before Web/Expo render; existing actionable retry and disabled stale controls handle failure without inventing settings or treating an unverified PATCH as success. No channel eligibility, API path, request shape or server policy changed. Focused tests pending for this new J12 change; previously recorded J04 browser and Expo results are separate.
