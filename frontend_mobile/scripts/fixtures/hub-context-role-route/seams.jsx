import { Text } from 'react-native-paper';
export const MediaTypeOptions = { Images: 'Images' };
export default function UnusedPublicHandoff() { return null; }
// This fixture asserts the context selection and header prop, not the post feed.
export function HubFeed({ scope, header }) {
  return <Text>Context destination {scope.type}:{scope.id} · {header.title}</Text>;
}
