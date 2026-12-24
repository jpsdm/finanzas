/**
 * Widgets do iPhone. Cada função marcada com 'widget' roda sozinha, fora do app:
 * nada de fora dela (imports, constantes) pode ser usado além dos componentes.
 */
import { Button, HStack, Image, Link, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import { background, buttonStyle, containerBackground, cornerRadius, font, foregroundStyle, frame } from '@expo/ui/swift-ui/modifiers';
import { createWidget } from 'expo-widgets';

type Balance = { balance: string; spent: string; at: string; hidden: boolean };

function BalanceView(props: Balance) {
  'widget';
  return (
    <VStack alignment="leading" spacing={4} modifiers={[containerBackground('#1c1b1a', 'widget')]}>
      <HStack>
        <Text modifiers={[font({ size: 13 }), foregroundStyle('#9a9993')]}>Saldo</Text>
        <Spacer />
        <Button target="olho" onPress={() => ({ hidden: !props.hidden })} modifiers={[buttonStyle('plain')]}>
          <Image systemName={props.hidden ? 'eye.slash' : 'eye'} size={16} color="#9a9993" />
        </Button>
      </HStack>
      <Spacer />
      <Text modifiers={[font({ size: 22, weight: 'bold' }), foregroundStyle('#f3f2ee')]}>
        {props.hidden ? 'R$ ••••' : props.balance}
      </Text>
      <Text modifiers={[font({ size: 12 }), foregroundStyle('#f5c48a')]}>
        {`Gasto do mês: ${props.hidden ? 'R$ ••••' : props.spent}`}
      </Text>
      <Text modifiers={[font({ size: 11 }), foregroundStyle('#9a9993')]}>{props.at}</Text>
    </VStack>
  );
}

function NewEntryView() {
  'widget';
  return (
    <HStack spacing={12} modifiers={[containerBackground('#1c1b1a', 'widget')]}>
      <Link destination="finanzas://lancamento?type=expense">
        <VStack spacing={6} modifiers={[frame({ maxWidth: 1000, maxHeight: 1000 }), background('#3a2326'), cornerRadius(16)]}>
          <Image systemName="minus.circle.fill" size={26} color="#df535e" />
          <Text modifiers={[font({ size: 14, weight: 'semibold' }), foregroundStyle('#f3f2ee')]}>Despesa</Text>
        </VStack>
      </Link>
      <Link destination="finanzas://lancamento?type=income">
        <VStack spacing={6} modifiers={[frame({ maxWidth: 1000, maxHeight: 1000 }), background('#1f3327'), cornerRadius(16)]}>
          <Image systemName="plus.circle.fill" size={26} color="#43b466" />
          <Text modifiers={[font({ size: 14, weight: 'semibold' }), foregroundStyle('#f3f2ee')]}>Receita</Text>
        </VStack>
      </Link>
    </HStack>
  );
}

export const balance = createWidget<Balance>('BalanceWidget', BalanceView, {
  balance: '—',
  spent: '—',
  at: 'Abra o finanzas',
  hidden: false,
});

export const newEntry = createWidget<object>('NewEntryWidget', NewEntryView, {});

// registra o desenho e já mostra o widget de botões
newEntry.updateSnapshot({});
