import { usePathname } from 'expo-router';
import { ShellContext } from '../../../components/shell/ShellContext';
export { useShell } from '../../../components/shell/ShellContext';
export { MoreScreen } from '../../../components/shell/MoreScreen';
import OwnerMore from '../../../app/owner/more';
import OrganizationMore from '../../../app/organization/more';
import OwnerInvoices from '../../../app/owner/invoice';
import OrganizationInvoices from '../../../app/organization/invoice';

const routes={
  '/owner/more':OwnerMore,'/organization/more':OrganizationMore,
  '/owner/invoice':OwnerInvoices,'/organization/invoice':OrganizationInvoices,
};
// Only navigator chrome is substituted: menus, role guards and guarded navigation come from actual layouts.
export function PersonaShell(props) {
  const path=usePathname();
  const Screen=routes[path];
  if(!Screen)throw new Error('Unexpected role menu destination: '+path);
  const chrome={...props,unreadCount:0,photoUrl:null,openNotifications:()=>{throw new Error('Notifications are outside the fixture');}};
  return <ShellContext.Provider value={chrome}><Screen key={path}/></ShellContext.Provider>;
}
