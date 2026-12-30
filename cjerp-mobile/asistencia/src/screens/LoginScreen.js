import React, { useState, useContext } from 'react';
import { View, StyleSheet, Image, Platform, ScrollView, KeyboardAvoidingView } from 'react-native';
import { TextInput, Button, Card, Snackbar } from 'react-native-paper';

import axios from 'axios/dist/browser/axios.cjs';
import { BASE_URL, APP_CODIGO } from '../config';
import { setSessionToken } from '../api/http';
import { UserContext } from '../context/UserContext';
import ControlTamano from '../components/ControlTamano';

// Carga segura de expo-network (no web)
let Network = null;
if (Platform.OS !== 'web') {
  Network = require('expo-network');
}


// Logo (Expo maneja web / android / ios)
const CJTelecomLogo = require('../../assets/logoCj.png');


// Construcción de la URL del backend de forma consistente
const API_PATH = '/auth/login'; // BASE_URL ya incluye /api
const API_URL = `${BASE_URL}${API_PATH}`;

export default function LoginScreen({ navigation }) {
  const [usuario, setUsuario] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const { setUserData } = useContext(UserContext);

  const handleLogin = async () => {
    setLoading(true);
    setError('');

    try {
      // Login unico del ERP: valida credenciales, usuario activo y que tenga rol de la app MOB_ASISTENCIA.
      const res = await axios.post(API_URL, { idUsuario: usuario.trim(), clave: password, app: APP_CODIGO });
      const login = res.data?.data;

      if (login?.token) {
        setSessionToken(login.token);
        let ipLocal = '';
        let networkType = '';

        if (Platform.OS !== 'web' && Network) {
          try {
            ipLocal = await Network.getIpAddressAsync();
          } catch {
            ipLocal = '0.0.0.0';
          }

          try {
            const net = await Network.getNetworkStateAsync();
            networkType = net?.type || '';
          } catch {
            networkType = '';
          }
        }

        setUserData({
          cuadrilla: login.cuadrilla,
          idusuario: login.idUsuario,
          nombreEmpleado: login.nombreEmpleado,
          ipLocal,
          networkType,
          codEmp: login.codEmp,
          CodVal: login.codVal
        });

        navigation.replace('MainMenu');
      } else {
        setError('La respuesta del servidor no es válida. Verifica EXPO_PUBLIC_API_BASE_URL.');
      }
    } catch (err) {
      if (err.response) {
        const body = err.response.data;
        const detalle = typeof body === 'string' ? body : body?.message;
        setError(err.response.status === 401 ? 'Usuario o contraseña incorrectos.' : `Error ${err.response.status}: ${detalle || 'Error de servidor'}`);
      } else if (err.request) {
        setError('No se pudo conectar con el servidor');
      } else {
        setError(err.message);
      }
      // No mostrar el error de Axios en consola para evitar doble mensaje
      // console.error(err);
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        contentContainerStyle={styles.scrollContainer}
        style={styles.scrollView}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.container}>
          <Card style={styles.card}>
            <View style={styles.logoContainer}>
              <Image source={CJTelecomLogo} style={styles.logo} resizeMode="contain" />
            </View>
            <Card.Content>
              <TextInput
                label="Usuario"
                value={usuario}
                onChangeText={setUsuario}
                autoCapitalize="none"
                style={styles.input}
              />
              <TextInput
                label="Contraseña"
                value={password}
                onChangeText={setPassword}
                secureTextEntry={!showPassword}
                style={styles.input}
                right={
                  <TextInput.Icon
                    icon={showPassword ? 'eye-off' : 'eye'}
                    onPress={() => setShowPassword(!showPassword)}
                  />
                }
              />
              <Button
                mode="contained"
                onPress={handleLogin}
                loading={loading}
                style={styles.button}
              >
                Entrar
              </Button>
            </Card.Content>
          </Card>
          <ControlTamano />
          <Snackbar
            visible={!!error}
            onDismiss={() => setError('')}
            duration={3000}
          >
            {error}
          </Snackbar>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  scrollView: Platform.select({
    web: { height: '100vh', backgroundColor: '#231F36' },
    default: { flex: 1, backgroundColor: '#231F36' },
  }),
  scrollContainer: {
    flexGrow: 1,
    justifyContent: 'center',
    backgroundColor: 'transparent',
    minHeight: Platform.OS === 'web' ? '100vh' : undefined,
  },
  container: {
    flex: 1,
    justifyContent: 'center',
    padding: 16,
    backgroundColor: 'transparent',
  },
  card: {
    borderRadius: 16,
    paddingVertical: 8
  },
  logoContainer: {
    alignItems: 'center',
    marginVertical: 16
  },
  logo: {
    width: 180,
    height: 48
  },
  input: {
    marginBottom: 12
  },
  button: {
    marginTop: 8
  }
});
