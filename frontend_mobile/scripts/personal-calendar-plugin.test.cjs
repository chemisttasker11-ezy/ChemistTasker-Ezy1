// Compile the real installed plugin, using the exact app configuration options.
// This verifies permission declarations, not a native build or device outcome.
const assert=require('node:assert/strict');
const {test}=require('node:test');
const fs=require('node:fs');
const path=require('node:path');
const {compileModsAsync}=require('expo/config-plugins');
const withCalendar=require('expo-calendar/app.plugin.js').default;

test('calendar plugin declares full calendar access on iOS and read/write on Android, without reminders',async()=>{
 const root=path.resolve(__dirname,'..');
 const app=JSON.parse(fs.readFileSync(path.join(root,'app.json'),'utf8')).expo;
 const options=app.plugins.find(row=>Array.isArray(row)&&row[0]==='expo-calendar')[1];
 const base={name:app.name,slug:app.slug,version:app.version,ios:{bundleIdentifier:app.ios.bundleIdentifier},android:{package:app.android.package}};
 const result=await compileModsAsync(withCalendar(base,options),{projectRoot:root,platforms:['ios','android'],introspect:true});
 const plist=result._internal.modResults.ios.infoPlist;
 assert.equal(plist.NSCalendarsUsageDescription,options.calendarPermission);
 assert.equal(plist.NSCalendarsFullAccessUsageDescription,options.calendarPermission);
 assert.equal(plist.NSCalendarsWriteOnlyAccessUsageDescription,undefined);
 assert.equal(plist.NSRemindersUsageDescription,undefined);
 assert.equal(plist.NSRemindersFullAccessUsageDescription,undefined);
 const permissions=result._internal.modResults.android.manifest.manifest['uses-permission'].map(row=>row.$['android:name']);
 assert.ok(permissions.includes('android.permission.READ_CALENDAR'));
 assert.ok(permissions.includes('android.permission.WRITE_CALENDAR'));
});
