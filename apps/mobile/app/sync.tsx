import { Redirect, useLocalSearchParams } from 'expo-router';

/** `finanzas://sync?host=…`: o mesmo código do QR, lido por fora do app. */
export default function SyncLink() {
  const params = useLocalSearchParams();
  return <Redirect href={{ pathname: '/sincronizar', params }} />;
}
