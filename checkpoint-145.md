# Phase 4 checkpoint 145 (scoped synthetic support GET test)

Base checkpoint 144 source 2b94281ce64325c27945f40949cf78460b798761, tree 8373a1eca91df578303eb7de56ffa07af5272016. Apply checkpoint-145.patch (SHA-256 2b81ffeecb621d00afcce45786150d65ef9f5a96b17752ae3808e389c5dd33c9) to restore f49cc2c928e55b08e12708d662d6d1131746f7d2 / 145f18bb8b02f5bb579b412e65af7fa88557898a.

Only support tests changed from backup 144: existing OTP export screen GET under export-only and combined list permissions, fixed path without person/search data, cache and CSRF/no export. Runtime tree unchanged. Expo 65270924 scoped RNW 16 cases, 31 adjacent, TypeScript, two scoped clean axe, both matched healthy screenshots byte-identical, independent review passed. Actual support candidate render and same site navigation proof in progress. No live accounts, real exports, installed testing, remote gates, or deployment.
