import { Column, LinearProgressIndicator, Text } from '@expo/ui/jetpack-compose';
import { background, fillMaxSize, fillMaxWidth, paddingAll } from '@expo/ui/jetpack-compose/modifiers';
import { createWidget } from 'expo-widgets';

/**
 * Everything is pre-formatted into plain strings/numbers by src/lib/widget.ts:
 * a widget runs in an isolated runtime (no hooks, no imports of app code, no Intl).
 */
export type SpendWidgetProps = {
  today: string; // "₹250"
  monthLine: string; // "₹12,400 spent in November"
  hasBudget: boolean;
  budgetRatio: number; // 0..1
  budgetLine: string; // "₹7,600 left of ₹20,000"
  overBudget: boolean;
};

const SpendWidget = (props: SpendWidgetProps) => {
  'widget';
  return (
    <Column
      modifiers={[fillMaxSize(), background('#16161C'), paddingAll(14)]}
      verticalArrangement={{ spacedBy: 4 }}>
      <Text color="#8B8B97" style={{ fontSize: 12 }}>
        Spent today
      </Text>
      <Text color="#F4F4F6" style={{ fontSize: 30, fontWeight: 'bold' }}>
        {props.today}
      </Text>
      <Text color="#8B8B97" style={{ fontSize: 12 }}>
        {props.monthLine}
      </Text>
      {props.hasBudget ? (
        <Column verticalArrangement={{ spacedBy: 4 }}>
          <LinearProgressIndicator
            progress={props.budgetRatio}
            color={props.overBudget ? '#FF6B6B' : '#3DDC97'}
            trackColor="#26262F"
            modifiers={[fillMaxWidth()]}
          />
          <Text color="#8B8B97" style={{ fontSize: 12 }}>
            {props.budgetLine}
          </Text>
        </Column>
      ) : (
        <Text color="#3DDC97" style={{ fontSize: 12 }}>
          Set a monthly budget in the app
        </Text>
      )}
    </Column>
  );
};

export default createWidget('SpendWidget', SpendWidget, {
  today: '₹0',
  monthLine: 'Open Money Manager to start',
  hasBudget: false,
  budgetRatio: 0,
  budgetLine: '',
  overBudget: false,
});
