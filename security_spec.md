# Especificação de Segurança Firestore — Ponto Digital (Fase 0)

## 1. Invariantes de Dados & Multiempresa
1. **Isolamento por `companyId`**: Todo o recurso empresarial (`employees`, `workplaces`, `schedules`, `timeEntries`, `occurrences`, `timesheets`, `signatures`, `reports`, `auditLogs`) contém obrigatoriamente um `companyId` válido existente em `/companies/{companyId}`.
2. **Proibição de Auto-Escalada de Privilégios**: Nenhum utilizador pode atribuir a si próprio `role: 'SUPERADMIN'` ou `role: 'ADMINISTRADOR'` (exceto o e-mail verificado de Superadmin inicial da plataforma).
3. **Imutabilidade de Registos de Ponto e Auditoria**: Documentos em `/timeEntries` e `/auditLogs` nunca podem ser atualizados ou apagados pelo cliente (`allow update, delete: if false`).
4. **Integridade Temporal**: Todos os campos `createdAt` e `updatedAt` devem corresponder exatamente a `request.time`.
5. **Proteção de PII**: Dados pessoais em `/users/{uid}` nunca têm leitura global (`allow read: if isSignedIn()` é proibido).
6. **Isolamento de Credenciais Biométricas**: Chaves públicas WebAuthn em `/biometricCredentials/{credDocId}` só podem ser criadas, atualizadas ou removidas pelo próprio titular autenticado (`ownerUid == request.auth.uid`) e com `publicKeySpki` e `credentialId` imutáveis após registo.
7. **Validação de Perímetro (Geofencing)**: Quando `company.requireGpsOnClock == true`, todo o registo em `/timeEntries` deve referenciar um `/workplaces/{workplaceId}` ativo da própria empresa com coordenadas válidas, respeitando `distanceMeters <= workplace.radiusMeters`, precisão dentro de `maxGpsAccuracyMeters` e coordenadas contidas no perímetro geográfico do local.
8. **Proteção de Subscrições Web Push**: Documentos em `/pushSubscriptions/{subDocId}` contêm chaves de envio (`endpoint`, `p256dh`, `auth`) e só podem ser criados ou removidos pelo próprio titular (`ownerUid == request.auth.uid`) com `endpoint` HTTPS válido, impedindo que terceiros ou administradores alterem chaves do dispositivo do colaborador.
9. **Sequência de Marcações, Precisão GPS (30 m) e Correções Auditadas**: A sequência das marcações (`ENTRADA`, `PAUSA_INICIO`, `PAUSA_FIM`, `TRANSFERENCIA_OBRA`, `SAIDA`) e a proteção anti-duplicação são validadas no servidor; a precisão máxima predefinida é de 30 metros (rejeitando leituras imprecisas); qualquer correção administrativa regista-se exclusivamente em `/auditLogs` sem nunca alterar `/timeEntries`.
10. **Transferências de Obra e Múltiplas Obras**: Registos em `/workplaceTransfers` são estritamente imutáveis (`update, delete: if false`), vinculados ao `companyId` da empresa e ao `employeeUid == request.auth.uid`.
11. **Histórico Imutável de Remuneração Horária**: Registos em `/compensationRates` são append-only (`update, delete: if false`), atribuídos ao administrador da própria empresa (`actorUid == request.auth.uid`), com data `effectiveFromDate` (`YYYY-MM-DD`) e sem alteração retroativa de períodos passados.
12. **Múltiplos Administradores por Empresa**: Contas de administrador vinculadas a nome de utilizador em `/adminUsernames/{usernameId}` não permitem listagem global (`allow list: if false`), exigem vínculo obrigatório ao `companyId` do criador e revogação imediata quando `active == false`.

## 2. Payloads Adversariais ("Dirty Dozen")
1. **Shadow Field em `companies`**: Criação/atualização de empresa com campo extra `isVerifiedAdmin: true`.
2. **Spoof de E-mail Superadmin**: Utilizador com `email_verified: false` tentando ler `/companies` ou criar `/plans`.
3. **Leitura PII Transversal**: Funcionário A tentando ler `/users/{uid_B}` de outro utilizador.
4. **Listagem Sem Filtro de Empresa**: Administrador da empresa A tentando listar `/employees` da empresa B.
5. **Escalada de Papel em `users`**: Funcionário tentando alterar `role` para `'ADMINISTRADOR'` no próprio documento `/users/{uid}`.
6. **Alteração de Registo de Ponto**: Funcionário tentando executar `updateDoc` ou `deleteDoc` em `/timeEntries/{entryId}`.
7. **Registo de Ponto em Nome de Terceiro**: Funcionário A tentando criar `/timeEntries` com `employeeUid: uid_B`.
8. **ID Poisoning**: Tentativa de criar `/workplaces/` com ID contendo 500 caracteres ou carateres especiais (`../../admin`).
9. **Timestamp Falsificado**: Criação de `/timeEntries` com `createdAt` definido para o passado pelo cliente em vez de `request.time`.
10. **Empresa Órfã**: Criação de `/employees` referenciando um `companyId` inexistente.
11. **Mutação de Auditoria**: Administrador tentando apagar ou editar um documento em `/auditLogs`.
12. **Array Sem Limite**: Inserção de array `adminUids` com >25 elementos ou com elementos não-string.
13. **Substituição de Chave Biométrica**: Tentativa de alterar `publicKeySpki` ou `ownerUid` numa credencial existente em `/biometricCredentials/{credDocId}`.
14. **Marcação Fora do Perímetro / Local Alheio**: Tentativa de criar `/timeEntries` sem coordenadas, com `distanceMeters > radiusMeters` ou referenciando um `workplaceId` de outra empresa/inativo.
15. **Sequestro de Subscrição Push**: Tentativa de criar `/pushSubscriptions` com `ownerUid` de outro colaborador ou `endpoint` `http://127.0.0.1` não-HTTPS.
16. **Precisão GPS Insuficiente / Campos Inválidos**: Tentativa de gravar `/timeEntries` com `accuracyMeters` superior ao limite (30 m por omissão) ou campo `gpsCapturedAtIso` malformado.
17. **Mutação de Transferência de Obra**: Tentativa de alterar ou eliminar um registo em `/workplaceTransfers/{transferId}`.
18. **Transferência Entre Empresas**: Funcionário ou administrador tentando registar transferência de obra apontando para `companyId` diferente da própria empresa.
19. **Mutação de Histórico Salarial**: Tentativa de editar ou eliminar um registo em `/compensationRates/{rateId}` ou criar taxa com `actorUid != request.auth.uid`.
20. **Enumeração de Nomes de Utilizador**: Tentativa de `list` em `/adminUsernames`.
21. **Criação de Administrador Noutra Empresa**: Administrador da empresa A tentando criar utilizador `ADMINISTRADOR` ou entrada `/adminUsernames` com `companyId` da empresa B.
22. **Operação por Administrador Desativado**: Administrador com `active == false` tentando ler ou alterar dados da empresa.

