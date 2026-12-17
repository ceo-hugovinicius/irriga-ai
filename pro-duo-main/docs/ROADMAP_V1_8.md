# 🗺️ Irriga.ai Pro-Duo — Roadmap Técnico v1.8.0

> **Versão Alvo:** 1.8.0  
> **Versão Base Atual:** [v1.6.7.a (SABIÁ)](file:///c:/irriga-ai/pro-duo-main/ROADMAP_V1_6_7_A.md)  
> **Pilares:** Previsibilidade Hídrica Visual, Inteligência de Safra Escalável (Pro-Duo & Pro-Max), UX "Apple Daylight" Descomplicada e Zero Dependências Externas (Offline-First).

---

## 📊 Task 1: Simulador Visual de Impacto Hídrico de Plantio (Curva do Sistema Atual vs. Atual + Nova Cultura)

### 🌾 O Conceito & Visão Humana:
Ao planejar o plantio ou consultar o catálogo de culturas, o agricultor familiar no Semiárido precisa saber com clareza imediata e sem contas matemáticas complexas:
1. **Quanta água o sítio já está comprometido a gastar** com tudo o que já está plantado na terra até o final de cada safra ativa.
2. **Qual será o impacto exato** no consumo de água da propriedade se ele decidir plantar aquela nova cultura que está pesquisando.

A ideia central é que a interface do app converse com o produtor de forma direta e visual:
> *"Olha, você está usando isso daqui e vai gastar isso tudo até o final de todas as culturas que você está cultivando até agora (linha de uso atual do sistema). Se você adicionar essa nova cultura que você está planejando, você provavelmente vai gastar isso tudo (atual + nova cultura)."*

---

### 🧠 Arquitetura Desacoplada: Curva Geral do Sistema (Compatibilidade Pro-Duo e Pro-Max)

- **Abstração Unificada do Sistema:**  
  Em vez de desenhar linhas separadas para *"Zona 1"*, *"Zona 2"* ou isolar canteiros específicos, o algoritmo gera uma **curva consolidada de demanda de água de todo o sistema** (`L/dia`).
- **Motivação Técnica e Agronômica:**
  1. **Clareza Cognitiva:** Para o agricultor, o que importa para a segurança do sítio é o balanço da **Caixa d'Água de 5.000 L** e da capacidade do poço artesiano como um todo. Linhas fragmentadas por zona poluiriam o gráfico sob a luz solar intensa.
  2. **Escalabilidade Imediata para o Pro-Max (Multi-Zonas):**  
     Na versão futura **Pro-Max** (que expande o hardware para 4, 6 ou 8 zonas simultâneas/sequenciais), o mesmo algoritmo e a mesma interface continuam 100% válidos. A curva de uso do sistema soma dinamicamente $\sum_{z=1}^{N} \text{Consumo}_z(t)$, garantindo que o investimento de código feito agora funcione tanto no Pro-Duo (2 zonas) quanto no Pro-Max.

---

### 🖥️ Onde a Função Deve Ser Integrada (Pontos de Entrada na UI)

1. **No Modal de Trocar / Cadastrar Cultura (`abrirPlantio` em `web-app/sheets.js`):**
   - Ao selecionar a cultura desejada e a data de plantio pretendida para uma zona, o modal renderiza um card com o **gráfico comparativo de impacto hídrico**.
   - O agricultor visualiza instantaneamente como a nova safra se encaixa na curva das outras zonas já ativas e se há folga ou risco de choque de cota.
2. **No Guia de Culturas & Espaçamentos / Catálogo (`abrirGuiaCulturas` em `web-app/sheets.js`):**
   - Ao navegar pelo catálogo de culturas para consultar preparo de solo e espaçamento (mesmo sem abrir um plantio definitivo), tocar em qualquer cultura (ex: Melancia, Palma Mexicana, Sorgo, Tomate) exibe a simulação: *"Se você plantar esta cultura hoje ou na próxima janela, veja como ficaria o consumo d'água do seu sítio"*.

---

### 📐 Especificação Visual & Renderização do Gráfico

1. **Componente Gráfico Leve e 100% Offline (SVG Inline / Canvas):**
   - **Zero dependências externas:** Não utilizar bibliotecas pesadas de CDN (como Chart.js ou D3.js) para preservar a operação offline-first no campo.
   - Renderização via **SVG inline vetorizado** nativo do navegador, com alta nitidez, responsividade e compatibilidade total com Android (PWA) e iPhone (iOS Safari).
2. **Elementos do Gráfico:**
   - **Eixo Horizontal (Tempo / Datas):** Do dia atual ($t = 0$) até a data de colheita mais distante entre as culturas vigentes e a nova planejada (horizonte de 30 a 90+ dias).
   - **Eixo Vertical (Volume em Litros/dia):** Escala automática em $L/\text{dia}$ com marcações legíveis.
   - **Linha 1 — Uso Atual do Sistema (Cor Neutra / Azul Suave):**  
     Projeção do consumo diário de água de todas as culturas que já estão no chão. A curva diminui gradativamente conforme cada cultura atinge sua data de colheita e sai de cena.
   - **Linha 2 — Uso com Nova Cultura (Cor Destaque Agronômico / Verde Vivo):**  
     Curva aditiva: `Uso Atual do Sistema (outras zonas) + Demanda Diária da Nova Cultura`. Mostra com clareza o pico de demanda hídrica e a duração da nova cultura.
   - **Linha de Referência de Segurança — Cota Diária do Sítio (Linha Pontilhada / Âmbar ou Vermelha):**  
     Indica o limite diário da propriedade (ex: $1.000\text{ L/dia}$). Se a Linha 2 cruzar a linha de cota em algum período, o trecho excedente ganha preenchimento de alerta translúcido.
3. **Card Informativo Resumido (Linguagem Humana):**
   - Abaixo do gráfico, exibir badges claros:
     - 💧 **Total Atual Comprometido:** `X mil litros até a última colheita`.
     - ➕ **Adicional da Nova Cultura:** `+Y mil litros previstos`.
     - 🎯 **Pico Combinado do Sítio:** `Z L/dia no dia DD/MM`.
     - 🛡️ **Status de Segurança:** `✅ 100% dentro da capacidade do sítio` ou `⚠️ Risco de choque de cota (+W L acima da cota entre dias D1 e D2)`.

---

### 🧮 Algoritmo no Motor Agronômico (`core/irriga-core.js`)

Criar uma função utilitária pura no core, reaproveitável tanto pelo Web-App quanto pelo simulador Node.js:

```javascript
/**
 * Projeta as curvas diárias de consumo hídrico do sistema (atual vs. simulado).
 * @param {Object} state - Estado global do sistema (zonas, solo, cota)
 * @param {number} targetZoneIdx - Índice da zona onde a nova cultura será simulada
 * @param {string} newCropId - ID da cultura pretendida (ou 'nenhuma')
 * @param {string} plantDate - Data ISO de plantio pretendida (YYYY-MM-DD)
 * @returns {Object} { datas: string[], usoAtualL: number[], usoSimuladoL: number[], cotaDiariaL: number, picoSimuladoL: number }
 */
C.projetarImpactoHidricoSistema = function (state, targetZoneIdx, newCropId, plantDate) {
  // 1. Determina a janela temporal máxima (hoje até colheita mais distante)
  // 2. Para cada dia t da janela:
  //    a) Soma consumo previsto das zonas ativas atuais (desconsiderando targetZoneIdx se estiver sendo substituída)
  //    b) Calcula consumo previsto da nova cultura no dia t (considerando DAP relativo a plantDate e Kc diário)
  //    c) Registra curvaAtual[t] e curvaSimulada[t] = curvaAtualSemTarget[t] + consumoNova[t]
  // 3. Retorna os arrays prontos para renderização no SVG
};
```

---

### 📋 Checklist de Entrega da Task:

- [ ] **Core Agronômico (`core/irriga-core.js`):** Implementação de `C.projetarImpactoHidricoSistema()` com testes de cálculo de Kc e interpolação de evapotranspiração para a janela temporal.
- [ ] **Componente Gráfico SVG (`web-app/app.js` ou `web-app/sheets.js`):** Função geradora de SVG leve (`renderGraficoImpactoHidrico(projecao)`), estilizada no padrão Apple Daylight, responsiva e com suporte a toque/hover para exibir volume por data.
- [ ] **Integração no Modal de Plantio (`abrirPlantio`):** Inserção do gráfico logo abaixo dos seletores de data e cultura, atualizando dinamicamente ao trocar de cultura ou mudar a data.
- [ ] **Integração no Guia de Culturas (`abrirGuiaCulturas`):** Inserção da prévia visual para permitir exploração educativa antes de decidir o plantio.
- [ ] **Validação com Simulação Multi-Zonas:** Teste garantindo que a curva do sistema se comporta de forma idêntica em arquitetura de 2 zonas (`Pro-Duo`) e arquitetura expandida (`Pro-Max`).

---

## 🔒 Task 2: Mascaramento e Blindagem Criptográfica do PIN (Anti-Vazamento no GitHub, LocalStorage e MQTT)

### 🚨 O Diagnóstico de Segurança:
Foi identificado que o PIN de 4 dígitos (atualmente `'1209'`) acabou sendo gravado diretamente em texto claro dentro dos arquivos de código-fonte (`web-app/app.js` e `web-app/sheets.js`). Como o repositório é versionado no Git e sincronizado com o GitHub, essa senha ficou exposta publicamente a qualquer pessoa que inspecionar os commits ou o repositório.

Além disso:
1. **Exposição em Botões de Interface:** O modal de bloqueio exibia o botão `[Usar PIN Mestre (1209)]`, entregando a senha mestra na tela para qualquer observador.
2. **Vazamento em Trânsito (MQTT):** O payload de sincronização transmitido ao broker público HiveMQ em `salvarConfigCloud()` estava enviando o campo `security.pin` em texto puro.
3. **Persistência Desprotegida no Navegador:** O valor ficava em texto aberto na chave `irriga_pin_backup` do `localStorage`.

---

### 🛡️ Arquitetura de Mascaramento & Criptografia (One-Way Hashing com Salt)

1. **Princípio do Conhecimento Zero (Zero Plaintext):**
   - **Nunca salvar a senha real:** Nem no Git, nem no `localStorage`, nem no broker MQTT.
   - O sistema passa a armazenar exclusivamente um **Hash Criptográfico Unidirecional (SHA-256) combinado com um Salt fixo**:  
     $$\text{Hash} = \text{SHA-256}(\text{PIN} + \text{Salt})$$
   - Como funções de hash são matematicamente irreversíveis, mesmo que alguém veja o hash no GitHub ou no MQTT, é computacionalmente impossível deduzir o PIN de 4 dígitos sem testar contra o salt.

2. **Resiliência Offline-First (Web Crypto API + Pure JS Fallback):**
   - No navegador (PWA), a geração do hash utiliza nativamente `crypto.subtle.digest('SHA-256', ...)`.
   - Como no campo o agricultor pode acessar o sistema via IP local sem HTTPS (`http://192.168.x.x`), onde `crypto.subtle` é desativado pelo navegador por segurança, o core conterá um **algoritmo leve de SHA-256 em puro JavaScript (~35 linhas)** garantindo funcionamento 100% autônomo e sem falhas.

3. **Higienização Total do Código no Git:**
   - Remoção de qualquer menção explícita a `'1209'` nos arquivos `.js`.
   - O estado inicial virgem do sistema passa a carregar apenas o `pinHash` pré-calculado correspondente à chave padrão.
   - Qualquer comparação de desbloqueio compara `gerarHash(pinDigitado) === S.security.pinHash`.

4. **Blindagem Visual nos Modais (`sheets.js`):**
   - No modal de ajustes: o PIN não é mais recuperado em texto puro para exibição. Exibe `Status: 🔒 PIN Protegido` com botão `[🔑 Redefinir PIN]`.
   - Para redefinir o PIN: o agricultor informa o PIN anterior e o novo PIN desejado. O sistema apenas valida o hash do anterior e salva o hash do novo.
   - No botão de recuperação de bloqueio: o texto é alterado de `Usar PIN Mestre (1209)` para `Usar PIN de Recuperação`.

5. **Higienização de Rede (MQTT HiveMQ):**
   - O objeto `security` enviado na nuvem transmitirá apenas `{ enabled: true/false }` (ou `pinHash` criptografado), garantindo sigilo absoluto na telemetria pública.

---

### 📋 Checklist de Entrega da Task:

- [ ] **Módulo Criptográfico Leve (`core/irriga-core.js` ou `web-app/app.js`):** Função determinística `C.hashPin(pin, salt)` com SHA-256 e fallback offline.
- [ ] **Expurgo de Senhas em Texto Puro:** Remoção de todas as ocorrências de `'1209'` hardcoded em `app.js` e `sheets.js`, migrando para `pinHash`.
- [ ] **Mascaramento no LocalStorage e MQTT:** Eliminação da chave `irriga_pin_backup` em texto puro e sanitização do payload MQTT.
- [ ] **Ajustes de UI:** Atualização da tela de Ajustes do Sítio e do botão de recuperação anti-lockout para ocultar valores brutos de senha.
