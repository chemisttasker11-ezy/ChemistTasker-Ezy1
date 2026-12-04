# Phase 4 checkpoint 149 (leave sequencing and targeted regression)

Base checkpoint 148 source 2c2b62239bf05e5ecd3be7ea9b364128d3b52c44 / tree 4dec6158ac397d27d931ddc0acafd6dadf279f4f. Apply checkpoint-149.patch (SHA-256 6ed90594d53795ec23d181f6ede9d24722cf5a9296dbf00009bfcc1e7e8d09be) to restore 0ca78028e0107fdc2fe36228c2ca3b45d34e3806 / 9b8518dad0a9f2fad94ebe48fc29365f11427d4a.

Two modified paths: the Expo route treats synchronous/rejected/invalid results under the same read mechanism, and while a same-scope read is underway it avoids offering another retry. Scoped tests cover balance-only failure, request-only failure, known empty, both unavailable and prior account cleanup. Five targeted mounted tests pass on isolated lane; integrated TypeScript and exact RNW, independent review and evidence linkage still in progress. Support case dropdown review is scoped GO. No hosted workflows, installed claim, real devices/records, live business action, full build acceptance or deployment.
