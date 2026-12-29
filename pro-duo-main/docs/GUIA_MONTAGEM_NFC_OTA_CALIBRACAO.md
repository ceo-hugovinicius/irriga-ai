# 🛠️ Guia de Montagem Física, Tag NFC, Calibração & OTA Remoto (`v2.0.0`)

> **Arquitetura de Campo:** `ESP32-WROOM-32D / 32U (38 pinos)` + `Placa de 8 Relés Optoacoplada` + `Sensor de Vazão Hall SF1` + `Sensor Ultrassônico à Prova d'Água (JSN-SR04T / AJ-SR04M)` + `Buzzer Ativo 5V`  
> **Sistemas Embarcados:** **S.A.B.I.Á.** (*Sistema Autônomo de Balanço hídrico e Irrigação Assistida*) + **L.U.Z.I.A.** (*Lógica Unificada de Zelo, Interação e Automação*)

---

## 1. Mapa Oficial de Ligação no Quadro Elétrico (Pinos & Relés 1 a 8)

### 🔌 A. Placa de 8 Relés (`Active LOW` · Remover jumper `JD-VCC` para isolamento óptico!)

| Número no Cabo | Borne Relé | Pino ESP32 | Sistema | Função Física no Sítio |
| :---: | :---: | :---: | :---: | :--- |
| **Relé 1** | `IN1` | `GPIO 4` | 🦅 **S.A.B.I.Á.** | **Válvula Mestre Geral 12V** *(pode ser desativada em Ajustes se não usada)* |
| **Relé 2** | `IN2` | `GPIO 16` | 🦅 **S.A.B.I.Á.** | **Válvula Solenoide Zona 1** *(Oeste — $128\text{ m}^2$)* |
| **Relé 3** | `IN3` | `GPIO 17` | 🦅 **S.A.B.I.Á.** | **Válvula Solenoide Zona 2** *(Leste — $158\text{ m}^2$)* |
| **Relé 4** | `IN4` | `GPIO 18` | 🦅 **S.A.B.I.Á.** | **RESERVADO: Bomba Hidráulica 12V** *(pressurização futura c/ partida suave)* |
| **Relé 5** | `IN5` | `GPIO 19` | ✨ **L.U.Z.I.A.** | **Canal Livre 1** *(ex: Lâmpada Externa, Laranjeiras, Cocho do Gado)* |
| **Relé 6** | `IN6` | `GPIO 23` | ✨ **L.U.Z.I.A.** | **Canal Livre 2** *(apelido e agendas configuráveis no rodapé do App)* |
| **Relé 7** | `IN7` | `GPIO 25` | ✨ **L.U.Z.I.A.** | **Canal Livre 3** *(apelido e agendas configuráveis no rodapé do App)* |
| **Relé 8** | `IN8` | `GPIO 5` | ✨ **L.U.Z.I.A.** | **Canal Livre 4** *(apelido e agendas configuráveis no rodapé do App)* |

> [!IMPORTANT]
> **Diodos Flyback `1N4007` Obrigatórios nas Bobinas 12V:**  
> Em cada válvula solenoide 12V (e futura bomba 12V), instale um diodo `1N4007` em paralelo com os fios da válvula (**faixa prateada no positivo `+12V`**, lado preto no negativo `GND`). Consulte [`GUIA_DIODO_FLYBACK_E_RELES.pdf`](./GUIA_DIODO_FLYBACK_E_RELES.pdf).

---

### 📏 B. Sensores, Buzzer Ativo 5V e Botões Desconectados

| Componente | Pino ESP32 | Alimentação | Regra Elétrica Crítica na Montagem |
| :--- | :---: | :---: | :--- |
| **Ultrassônico `TRIG`** *(JSN-SR04T V3.0)* | `GPIO 32` | Placa `3V3` | Ligação direta `GPIO 32 -> TRIG` (sem resistor!). |
| **Ultrassônico `ECHO`** *(JSN-SR04T V3.0)* | `GPIO 33` | Placa `3V3` | Ligação direta `ECHO -> GPIO 33` (com o sensor alimentado em `3V3`, o `ECHO` nunca passa de `3,3V` — **zero resistores!**). |
| **Sensor de Vazão Hall `SF1`** | `GPIO 21` | `5V` | **Ligação direta `Fio Amarelo -> GPIO 21` (sem resistores!)**: a partir da `v2.0.3`, o `GPIO 21` usa `INPUT_PULLUP` interno de `3,3V` compatível com a saída *Open-Collector* do `SF1`. |
| **Buzzer Ativo 5V** | `GPIO 2` | `3.3V` / `5V` | Positivo do módulo no `GPIO 2` (ou `VCC` + sinal em `GPIO 2` se módulo de 3 pinos) e `GND`. O firmware usa PWM $24\text{ kHz}$ para produzir micro-chirps suaves (*"Canto do Sabiá"*) e silêncio automático das `21h` às `06h`. |
| **4 Botões Físicos (Futuro)** | `13, 14, 26, 27` | — | **Não conectar fios agora.** O firmware mantém esses pinos isolados por software (`botoes_fisicos_ativos = false`) para que nunca sofram interferência eletromagnética com os bornes vazios. Quando soldar no futuro, basta ativar a chave em **⚙️ Ajustes**. |
| **Display OLED 0.96"** | *Removido* | — | Substituído integralmente pelo **Console Presencial Inferior** + **Tag NFC Local**. |

---

## 2. Como Configurar o Wi-Fi do Sítio e Gravar a Tag NFC (Funciona Mesmo Sem Internet!)

1. **Primeira Ligação na Tomada:**
   - Como o ESP32 ainda não conhece a senha do Wi-Fi do sítio, ele criará automaticamente a rede Wi-Fi aberta **`Irriga.ai-Local`**.
   - Conecte seu celular nessa rede e abra `http://192.168.4.1/` (ou aguarde a janela abrir sozinha).
2. **Fixando o Endereço IP Local Estático:**
   - Na aba **"📶 Wi-Fi, IP Fixo p/ Tag NFC"**, informe o nome e a senha do Wi-Fi do sítio e defina um **IP Fixo Local** fora da faixa inicial do DHCP do roteador (ex.: `192.168.1.150` ou `192.168.0.150`, com Gateway `192.168.1.1`).
   - Clique em **Salvar**. O ESP32 passará a responder **sempre** naquele IP fixo E também em **`http://irriga.local/`**!
3. **Gravando a Etiqueta NFC (30 segundos):**
   - Instale o app gratuito **NFC Tools** (iOS ou Android).
   - Vá em **Escrever** → **Adicionar um registro** → **URL / URI**.
   - Cole o link fixo exibido no Console (ex.: `http://192.168.1.150/`).
   - Toque em **Escrever** e encoste o celular na Tag NFC colada na porta do quadro elétrico!
   - **Pronto:** Sempre que alguém no sítio estiver conectado ao Wi-Fi local (mesmo que o cabo de fibra/internet da rua tenha rompido!), encostar o celular na Tag NFC abrirá instantaneamente o **Console Presencial** direto da memória interna do ESP32, além de sincronizar o relógio interno do microcontrolador com a hora exata do celular!

---

## 3. Como Calibrar os Sensores sem Dor de Cabeça

### 🚰 A. Sensor de Vazão (`SF1`) — Método do Tê + Registro Manual (Sem Cronômetro!)
1. Instale um **Tê com registro manual** logo após o sensor de vazão.
2. No App (ou no Console Local NFC), abra **🎯 Calibrar → Sensor de Vazão (Balde/Tê)**.
3. Marque a opção *"Abrir Válvula Mestre (Relé 1)"* (se o sensor ficar depois da Válvula Mestre; as Zonas 1 e 2 permanecerão fechadas) e toque em **▶️ 1. Iniciar Contagem de Pulsos**.
4. Abra o registro manual até encher uma **Garrafa PET de 2 L**, **Galão de 5 L** ou **Balde de 10 L/20 L** até a boca, e feche o registro. *(Não precisa cronometrar: o ESP32 conta os pulsos exatos e mede o tempo do primeiro ao último pulso sozinho!).*
5. Toque no botão correspondente ao recipiente enchido e clique em **✅ Salvar Real**.

### 🪣 B. Sensor Ultrassônico da Caixa d'Água (`1.000 L` · Reserva do Gado `300 L`)
1. **Dimensões de Fábrica Configuradas (`v2.0.1`):** Caixa de **`1.000 L`**, Cota Diária de **`2.000 L/dia`** (com reposição entre os turnos) e **Reserva Mínima Intocável de `300 L` para o gado** (a irrigação automática segura/fecha as válvulas imediatamente ao atingir `300 L`, enquanto o botão manual *"Regar agora"* continua obedecendo ao comando humano). Todas essas medidas podem ser alteradas a qualquer momento em **⚙️ Ajustes**.
2. Fixe a sonda à prova d'água na tampa da caixa apontando reto para a água, garantindo **pelo menos $22\text{ a }25\text{ cm}$ de distância livre** acima do nível máximo da boia mecânica (zona morta acústica natural do sensor JSN-SR04T).
2. Quando a caixa estiver cheia pela boia, toque uma única vez em **🪣 A Caixa Está Cheia Agora** para registrar o `100%`.
3. Ligue a chave **🎯 Aprendizado Passivo do Fundo**: nos dias seguintes, conforme a caixa for esvaziando, sempre que o sensor registrar 6 leituras seguidas firmes de uma profundidade maior, ele salvará sozinho o novo fundo real na memória Flash!
4. **Passo Crucial de Segurança:** Assim que a caixa tiver secado (ou atingido o fundo mínimo) uma vez, **desligue/trave a chave (`🔒 Travar Agora`)**. Com ela travada, se alguém levantar a tampa da caixa para olhar dentro, o **Filtro Anti-Tampa Aberta** ignora o salto repentino da leitura e protege 100% a calibração!

---

## 4. Como Fazer Atualizações Over-The-Air (OTA) Morando em Outra Cidade

Sim — a atualização remota à distância é **100% viável, nativa e protegida contra quedas de internet**!

- **Proteção Anti-Brick (`min_spiffs.csv` Dual-OTA):** A memória de $4\text{ MB}$ do ESP32 foi dividida em duas partições gêmeas (`app0` e `app1`). Se a internet rural cair em 70% do download, o ESP32 descarta o arquivo incompleto e continua rodando normalmente na partição atual, além de **fechar todas as válvulas** antes de iniciar qualquer gravação.
- **Passo a Passo à Distância (Outra Cidade):**
  1. Faça sua alteração no código e envie (`git push`) para o GitHub.
  2. No GitHub, abra a aba **Actions → `Build Firmware ESP32 (OTA .bin)`** → clique em **Run workflow** e digite uma tag (ex.: `v2.0.1`). O GitHub compilará o `firmware.bin` na nuvem e criará um link HTTPS direto na aba *Releases*!
  3. Abra o App Irriga.ai da sua cidade, vá em **⚙️ Ajustes → 🚀 Atualização OTA**, cole o link HTTPS do `firmware.bin`, confirme seu **PIN de 4 dígitos** e clique em **Disparar Atualização Remota**. Em ~35 segundos o ESP32 no sítio aparecerá online já na versão nova!
