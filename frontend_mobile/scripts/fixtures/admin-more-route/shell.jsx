import { usePathname } from 'expo-router';
import { ShellContext } from '../../../components/shell/ShellContext';
export { useWorkerShell } from '../../../components/shell/useWorkerShell';
export { useShell } from '../../../components/shell/ShellContext';
export { MoreScreen } from '../../../components/shell/MoreScreen';
import OwnerChain from '../../../app/owner/chain';
import OrganizationChain from '../../../app/organization/chain';
import OwnerMore from '../../../app/owner/more';
import OrganizationMore from '../../../app/organization/more';
import OtherStaffMore from '../../../app/otherstaff/more';
import OtherStaffLearning from '../../../app/otherstaff/learning';
import PharmacistMore from '../../../app/pharmacist/more';
import ExplorerMore from '../../../app/explorer/more';
import PharmacistLearning from '../../../app/pharmacist/learning';
import ExplorerLearning from '../../../app/explorer/learning';
import OwnerLearning from '../../../app/owner/learning';
import OrganizationLearning from '../../../app/organization/learning';
import OwnerInvoices from '../../../app/owner/invoice';
import OrganizationInvoices from '../../../app/organization/invoice';

import PharmacistEntry from '../../../app/pharmacist';
import OtherStaffEntry from '../../../app/otherstaff';
import PharmacistDashboard from '../../../app/pharmacist/dashboard';
import OtherStaffDashboard from '../../../app/otherstaff/dashboard';

import OwnerDashboard from '../../../app/owner/dashboard';
import ExplorerDashboard from '../../../app/explorer/dashboard';

const routes={
  '/owner/chain':OwnerChain,'/organization/chain':OrganizationChain,
  '/owner/dashboard':OwnerDashboard,'/explorer/dashboard':ExplorerDashboard,
  '/pharmacist':PharmacistEntry,'/otherstaff':OtherStaffEntry,
  '/pharmacist/dashboard':PharmacistDashboard,'/otherstaff/dashboard':OtherStaffDashboard,
  '/owner/more':OwnerMore,'/organization/more':OrganizationMore,
  '/owner/invoice':OwnerInvoices,'/organization/invoice':OrganizationInvoices,
  '/otherstaff/more':OtherStaffMore,'/otherstaff/learning':OtherStaffLearning,
  '/pharmacist/more':PharmacistMore,'/explorer/more':ExplorerMore,
  '/pharmacist/learning':PharmacistLearning,'/explorer/learning':ExplorerLearning,
  '/owner/learning':OwnerLearning,'/organization/learning':OrganizationLearning,
};
// Only navigator chrome is substituted: menus, role guards and guarded navigation come from actual layouts.
export function PersonaShell(props) {
  const path=usePathname();
  const Screen=routes[path];
  if(!Screen)throw new Error('Unexpected role menu destination: '+path);
  const chrome={...props,unreadCount:0,photoUrl:null,openNotifications:()=>{throw new Error('Notifications are outside the fixture');}};
  return <ShellContext.Provider value={chrome}><Screen key={path}/></ShellContext.Provider>;
}
