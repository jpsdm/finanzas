import { Alert } from 'react-native';
import type { Scope } from '@finanzas/core/features/entries';

/** Parcela ou conta fixa: pergunta até onde a mudança vai. */
export const askScope = (series: boolean) =>
  new Promise<Scope | null>((resolve) => {
    if (!series) return resolve('one');
    Alert.alert(
      'Aplicar em quais?',
      undefined,
      [
        { text: 'Só esta', onPress: () => resolve('one') },
        { text: 'Esta e as próximas', onPress: () => resolve('following') },
        { text: 'Todas', onPress: () => resolve('all') },
      ],
      { cancelable: true, onDismiss: () => resolve(null) },
    );
  });
