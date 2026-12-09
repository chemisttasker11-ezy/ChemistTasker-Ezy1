export default function UnexpectedRoute() {
  window.unexpected.push('billing or policy mounted');
  throw Error('This organization fixture does not mount billing or policy');
}
