import React from 'react';
import { View, StyleSheet } from 'react-native';
import { Button } from 'react-native-paper';
import { ESCALA_MAX, ESCALA_MIN, ESCALA_PASO, useEscalaUi } from '../context/EscalaUiContext';

/** A- / A+ para achicar o agrandar toda la pantalla (celulares donde los botones se ven muy grandes). */
export default function ControlTamano() {
  const { escala, cambiar, restablecer } = useEscalaUi();
  return (
    <View style={styles.fila} accessibilityLabel="Tamaño de la pantalla">
      <Button mode="outlined" compact onPress={() => cambiar(-ESCALA_PASO)} disabled={escala <= ESCALA_MIN} accessibilityLabel="Achicar pantalla">A−</Button>
      <Button mode="text" compact onPress={restablecer} accessibilityLabel="Tamaño normal">{Math.round(escala * 100)}%</Button>
      <Button mode="outlined" compact onPress={() => cambiar(ESCALA_PASO)} disabled={escala >= ESCALA_MAX} accessibilityLabel="Agrandar pantalla">A+</Button>
    </View>
  );
}

const styles = StyleSheet.create({
  fila: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8, marginVertical: 8 },
});
