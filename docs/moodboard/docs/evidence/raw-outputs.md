# Raw evidence.sh outputs

> The unedited readback of every settlement, saga and reclaim run, native and earlier.

Generated from [`docs/evidence/native/fake-settlement-f1.txt`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/evidence/native/fake-settlement-f1.txt), [`docs/evidence/native/reclaim-after-proof-r3.txt`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/evidence/native/reclaim-after-proof-r3.txt), [`docs/evidence/native/saga-s1-recovered.txt`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/evidence/native/saga-s1-recovered.txt), [`docs/evidence/native/saga-s2-rolledback.txt`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/evidence/native/saga-s2-rolledback.txt), [`docs/evidence/native/saga-s3-recovered.txt`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/evidence/native/saga-s3-recovered.txt), [`docs/evidence/native/saga-s4-rolledback.txt`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/evidence/native/saga-s4-rolledback.txt), [`docs/evidence/native/saga-s5-recovered.txt`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/evidence/native/saga-s5-recovered.txt), [`docs/evidence/native/saga-s6-recovered.txt`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/evidence/native/saga-s6-recovered.txt), [`docs/evidence/native/settle-n1.txt`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/evidence/native/settle-n1.txt), [`docs/evidence/native/settle-n3.txt`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/evidence/native/settle-n3.txt), [`docs/evidence/native/settle-n4.txt`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/evidence/native/settle-n4.txt), [`docs/evidence/native/settle-n5.txt`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/evidence/native/settle-n5.txt), [`docs/evidence/native/settle-n6.txt`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/evidence/native/settle-n6.txt), [`docs/evidence/native/settle-n7.txt`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/evidence/native/settle-n7.txt), [`docs/evidence/post-audit/run-1b-settlement.txt`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/evidence/post-audit/run-1b-settlement.txt), [`docs/evidence/post-audit/run-2b-saga.txt`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/evidence/post-audit/run-2b-saga.txt) at [`4cf4186`](https://github.com/Jaydearcadian/Wrackline/tree/4cf41867ad36a004b363285269637ba11d7997ee) (devtools-webapp, 2026-12-05).

The unedited output of `script/evidence.sh`. The script reads every hop back from the chains and exits 0 only if every gating row verifies. `NOTE` rows never gate.

## Native runs

The runs on Wrackline's own origins, 2026-12-05. Listed in [Native runs](native.md).

## fake-settlement-f1.txt

[Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/evidence/native/fake-settlement-f1.txt)

```text
# Wrackline evidence readback
# generated: 2026-12-05T10:54:39Z   origin: decided from chain state (see the ORIGIN row and the last line)
# RPCs: sepolia https://ethereum-sepolia-rpc.publicnode.com  base https://sepolia.base.org  lasna https://lasna-rpc.rnk.dev

STATUS     HOP                                          READBACK
------     ---                                          --------
OK         0 origin (sepolia) RPC chain id              11155111
OK         0 Lasna RPC chain id                         5318007
OK         0 Base Sepolia RPC chain id                  84532
OK         1 origin tx (sepolia, chain 11155111)        success, block 12275519
OK           origin event emitted                       by 0x2e8df9faa9ba703fa63fcf055c53e36105718376, key 0xf8d3c4d4a56c.., log index 80
OK           emitter is one of the watch's origins      0x2e8df9faa9ba703fa63fcf055c53e36105718376 on chain 11155111, topic 0xba820109c5..
OK           ORIGIN                                     REAL ORIGIN (SETTLEMENT_DESK recorded in deployments/origins.env)
OK         2 reactive tx (Lasna 5318007)                success
OK           watch Seen this origin tx                  Seen(chain 11155111, 0x2e8df9faa9ba703fa63fcf055c53e36105718376, txHash = origin tx)
OK           watch Requested a callback for it          Requested(key 0xf8d3c4d4a56c.., chain 11155111, origin tx, log index 80)
OK           CallbackRequest emitted by system contract 1 request(s)
NOTE       3 system contract getCallbacks record        empty. NOT used as the delivery proof: it stayed empty for deliveries that hop 4 shows went through the proxy. The docs say empty means 'not recorded yet'. Delivery is proven by the proxy row below.
OK         4 callback tx (Base Sepolia 84532)           success, block 67731044
OK           delivered through the callback proxy       to proxy 0x476F44b11F5C942c58f4c8E3d0300E5710743585, deliverCallback(0x8d1f0fa1), sent by 0xf9f61c1d3325e2d4abb55dd9e0db84f7a0d914b0, tx gas limit 400000
OK           Proven event from the gate                 event 0xfce3f7380661.. key 0x5608affdddb8.. topic0 0xba820109c5.., origin amount 2500000
OK           proof names the origin tx we cited         matches
OK           proof's event id is this origin log        eventIdOf(11155111, emitter, origin tx, log 80)
OK           proof's key id is this origin's key        keyIdOf(11155111, emitter, key)
OK           proof's outcome (topic0) is the origin event's 0xba820109c5..
OK           the gate holds the proof now               routed(eventId) = true
OK         5 release tx (Base Sepolia 84532)            success, block 67731055
OK           release came after the proof               block 67731055 >= callback block 67731044
OK           Wracklined receipt from the gate           commitment 0x54ab9de4ec3e.. event 0xfce3f7380661..
OK           beneficiary / token / payout               0x1d771ec828755949f4d3701647667f1f17051239  token 0x0cdbe0eaaafa57eb60fb3f1a3a5ef82b080bcf38  payout 1000000
OK           origin amount reported                     2500000 (origin units, NOT the payout)
OK           direct delivery                            true: beneficiary was paid in this tx
OK           receipt names the origin tx we cited       matches
OK           release used the proof from hop 4          same eventId
OK           event id is this origin log                eventIdOf(11155111, emitter, origin tx, log 80)
OK           commitment and proof share the key         keyId 0x5608affdddb8..
OK           commitment id is this origin's key         commitmentIdOf(11155111, emitter, key, sponsor 0xe2959b9fe3a896545e0e19b254fd42c4f63abf6e, topic 0x0000000000..)
OK           state delta (beneficiary balance)          +1000000  (11000000 -> 12000000)  equals the receipt's payout
OK         6 gate trusts exactly this watch             0x1D784B10677e87E3E934a3aa688E86fB536c382d
OK           watch points at this gate                  0x019456E316cEb84FC733570fA567c34fb2E4d183

ORIGIN: REAL ORIGIN (SETTLEMENT_DESK recorded in deployments/origins.env)
RESULT: every hop verified from chain state.
```

## reclaim-after-proof-r3.txt

[Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/evidence/native/reclaim-after-proof-r3.txt)

```text
# Wrackline evidence readback
# generated: 2026-12-05T08:37:45Z   origin: decided from chain state (see the ORIGIN row and the last line)
# RPCs: sepolia https://ethereum-sepolia-rpc.publicnode.com  base https://sepolia.base.org  lasna https://lasna-rpc.rnk.dev

STATUS     HOP                                          READBACK
------     ---                                          --------
OK         0 origin (sepolia) RPC chain id              11155111
OK         0 Lasna RPC chain id                         5318007
OK         0 Base Sepolia RPC chain id                  84532
OK         1 origin tx (sepolia, chain 11155111)        success, block 12274837
OK           origin event emitted                       by 0x77564e496aa2a2fad35851d6fb7c9f1160b3b637, key 0x55333a77ecdb.., log index 99
OK           emitter is one of the watch's origins      0x77564e496aa2a2fad35851d6fb7c9f1160b3b637 on chain 11155111, topic 0xba820109c5..
OK           ORIGIN                                     REAL ORIGIN (SETTLEMENT_DESK recorded in deployments/origins.env)
OK         2 reactive tx (Lasna 5318007)                success
OK           watch Seen this origin tx                  Seen(chain 11155111, 0x77564e496aa2a2fad35851d6fb7c9f1160b3b637, txHash = origin tx)
OK           watch Requested a callback for it          Requested(key 0x55333a77ecdb.., chain 11155111, origin tx, log index 99)
OK           CallbackRequest emitted by system contract 1 request(s)
NOTE       3 system contract getCallbacks record        empty. NOT used as the delivery proof: it stayed empty for deliveries that hop 4 shows went through the proxy. The docs say empty means 'not recorded yet'. Delivery is proven by the proxy row below.
OK         4 callback tx (Base Sepolia 84532)           success, block 67685267
OK           delivered through the callback proxy       to proxy 0x476F44b11F5C942c58f4c8E3d0300E5710743585, deliverCallback(0x8d1f0fa1), sent by 0xf9f61c1d3325e2d4abb55dd9e0db84f7a0d914b0, tx gas limit 400000
OK           Proven event from the gate                 event 0x3623666a39ba.. key 0xabffe745a2c4.. topic0 0xba820109c5.., origin amount 1000000
OK           proof names the origin tx we cited         matches
OK           proof's event id is this origin log        eventIdOf(11155111, emitter, origin tx, log 99)
OK           proof's key id is this origin's key        keyIdOf(11155111, emitter, key)
OK           proof's outcome (topic0) is the origin event's 0xba820109c5..
OK           the gate holds the proof now               routed(eventId) = true
OK         5 release tx (Base Sepolia 84532)            success, block 67689984
OK           release came after the proof               block 67689984 >= callback block 67685267
OK           Wracklined receipt from the gate           commitment 0x7ed079580442.. event 0x3623666a39ba..
OK           beneficiary / token / payout               0x1d771ec828755949f4d3701647667f1f17051239  token 0x0cdbe0eaaafa57eb60fb3f1a3a5ef82b080bcf38  payout 1000000
OK           origin amount reported                     1000000 (origin units, NOT the payout)
OK           direct delivery                            true: beneficiary was paid in this tx
OK           receipt names the origin tx we cited       matches
OK           release used the proof from hop 4          same eventId
OK           event id is this origin log                eventIdOf(11155111, emitter, origin tx, log 99)
OK           commitment and proof share the key         keyId 0xabffe745a2c4..
OK           commitment id is this origin's key         commitmentIdOf(11155111, emitter, key, sponsor 0xe2959b9fe3a896545e0e19b254fd42c4f63abf6e, topic 0x0000000000..)
OK           state delta (beneficiary balance)          +1000000  (5000000 -> 6000000)  equals the receipt's payout
OK         6 gate trusts exactly this watch             0x6E6497DAd942B340807803B5a051812c79116187
OK           watch points at this gate                  0xFebD2ed534D6180fE77902C3A4DDd23B2AAc7BC5

ORIGIN: REAL ORIGIN (SETTLEMENT_DESK recorded in deployments/origins.env)
RESULT: every hop verified from chain state.
```

## saga-s1-recovered.txt

[Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/evidence/native/saga-s1-recovered.txt)

```text
# Wrackline evidence readback
# generated: 2026-12-05T08:17:09Z   origin: decided from chain state (see the ORIGIN row and the last line)
# RPCs: sepolia https://ethereum-sepolia-rpc.publicnode.com  base https://sepolia.base.org  lasna https://lasna-rpc.rnk.dev

STATUS     HOP                                          READBACK
------     ---                                          --------
OK         0 origin (base) RPC chain id                 84532
OK         0 Lasna RPC chain id                         5318007
OK         1 origin tx (base, chain 84532)              success, block 67683765
OK           origin event emitted                       by 0xbbf2367212a3f9ad0e402343ef2394fca5a468ef, key 0x36eda387e0b6.., log index 15
OK           emitter is one of the watch's origins      0xbbf2367212a3f9ad0e402343ef2394fca5a468ef on chain 84532, topic 0x0f94649b9b..
OK           ORIGIN                                     REAL ORIGIN (SAGA_DESK recorded in deployments/origins.env)
OK         2 reactive tx (Lasna 5318007)                success
OK           watch Seen this origin tx                  Seen(chain 84532, 0xbbf2367212a3f9ad0e402343ef2394fca5a468ef, txHash = origin tx)
OK           watch Requested a callback for it          Requested(key 0x36eda387e0b6.., chain 84532, origin tx, log index 15)
OK           CallbackRequest emitted by system contract 1 request(s)
NOTE       3 system contract getCallbacks record        empty. NOT used as the delivery proof: it stayed empty for deliveries that hop 4 shows went through the proxy. The docs say empty means 'not recorded yet'. Delivery is proven by the proxy row below.
OK         4 callback tx (Base Sepolia 84532)           success, block 67683770
OK           delivered through the callback proxy       to proxy 0x476F44b11F5C942c58f4c8E3d0300E5710743585, deliverCallback(0x8d1f0fa1), sent by 0xf9f61c1d3325e2d4abb55dd9e0db84f7a0d914b0, tx gas limit 400000
OK           Proven event from the gate                 event 0x8a271ec46926.. key 0x8bf5d397893b.. topic0 0x0f94649b9b.., origin amount 3000000
OK           proof names the origin tx we cited         matches
OK           proof's event id is this origin log        eventIdOf(84532, emitter, origin tx, log 15)
OK           proof's key id is this origin's key        keyIdOf(84532, emitter, key)
OK           proof's outcome (topic0) is the origin event's 0x0f94649b9b..
OK           the gate holds the proof now               routed(eventId) = true
OK         5 release tx (Base Sepolia 84532)            success, block 67683793
OK           release came after the proof               block 67683793 >= callback block 67683770
OK           Wracklined receipt from the gate           commitment 0x1c7c6cd753a0.. event 0x8a271ec46926..
OK           beneficiary / token / payout               0x1d771ec828755949f4d3701647667f1f17051239  token 0x0cdbe0eaaafa57eb60fb3f1a3a5ef82b080bcf38  payout 1000000
OK           origin amount reported                     3000000 (origin units, NOT the payout)
OK           direct delivery                            true: beneficiary was paid in this tx
OK           receipt names the origin tx we cited       matches
OK           release used the proof from hop 4          same eventId
OK           event id is this origin log                eventIdOf(84532, emitter, origin tx, log 15)
OK           commitment and proof share the key         keyId 0x8bf5d397893b..
OK           commitment id is this origin's key         commitmentIdOf(84532, emitter, key, sponsor 0xe2959b9fe3a896545e0e19b254fd42c4f63abf6e, topic 0x0f94649b9b..)
OK           state delta (beneficiary balance)          +1000000  (2000000 -> 3000000)  equals the receipt's payout
OK         6 gate trusts exactly this watch             0x6E6497DAd942B340807803B5a051812c79116187
OK           watch points at this gate                  0xFebD2ed534D6180fE77902C3A4DDd23B2AAc7BC5

ORIGIN: REAL ORIGIN (SAGA_DESK recorded in deployments/origins.env)
RESULT: every hop verified from chain state.
```

## saga-s2-rolledback.txt

[Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/evidence/native/saga-s2-rolledback.txt)

```text
# Wrackline evidence readback
# generated: 2026-12-05T08:17:36Z   origin: decided from chain state (see the ORIGIN row and the last line)
# RPCs: sepolia https://ethereum-sepolia-rpc.publicnode.com  base https://sepolia.base.org  lasna https://lasna-rpc.rnk.dev

STATUS     HOP                                          READBACK
------     ---                                          --------
OK         0 origin (base) RPC chain id                 84532
OK         0 Lasna RPC chain id                         5318007
OK         1 origin tx (base, chain 84532)              success, block 67683904
OK           origin event emitted                       by 0xbbf2367212a3f9ad0e402343ef2394fca5a468ef, key 0xfd075905eaeb.., log index 15
OK           emitter is one of the watch's origins      0xbbf2367212a3f9ad0e402343ef2394fca5a468ef on chain 84532, topic 0x625b63217b..
OK           ORIGIN                                     REAL ORIGIN (SAGA_DESK recorded in deployments/origins.env)
OK         2 reactive tx (Lasna 5318007)                success
OK           watch Seen this origin tx                  Seen(chain 84532, 0xbbf2367212a3f9ad0e402343ef2394fca5a468ef, txHash = origin tx)
OK           watch Requested a callback for it          Requested(key 0xfd075905eaeb.., chain 84532, origin tx, log index 15)
OK           CallbackRequest emitted by system contract 1 request(s)
NOTE       3 system contract getCallbacks record        empty. NOT used as the delivery proof: it stayed empty for deliveries that hop 4 shows went through the proxy. The docs say empty means 'not recorded yet'. Delivery is proven by the proxy row below.
OK         4 callback tx (Base Sepolia 84532)           success, block 67683912
OK           delivered through the callback proxy       to proxy 0x476F44b11F5C942c58f4c8E3d0300E5710743585, deliverCallback(0x8d1f0fa1), sent by 0xf9f61c1d3325e2d4abb55dd9e0db84f7a0d914b0, tx gas limit 400000
OK           Proven event from the gate                 event 0xd83defbd0c5c.. key 0x279afe26e335.. topic0 0x625b63217b.., origin amount 3000000
OK           proof names the origin tx we cited         matches
OK           proof's event id is this origin log        eventIdOf(84532, emitter, origin tx, log 15)
OK           proof's key id is this origin's key        keyIdOf(84532, emitter, key)
OK           proof's outcome (topic0) is the origin event's 0x625b63217b..
OK           the gate holds the proof now               routed(eventId) = true
OK         5 release tx (Base Sepolia 84532)            success, block 67683931
OK           release came after the proof               block 67683931 >= callback block 67683912
OK           Wracklined receipt from the gate           commitment 0xf3e40b6d961c.. event 0xd83defbd0c5c..
OK           beneficiary / token / payout               0x1d771ec828755949f4d3701647667f1f17051239  token 0x0cdbe0eaaafa57eb60fb3f1a3a5ef82b080bcf38  payout 1000000
OK           origin amount reported                     3000000 (origin units, NOT the payout)
OK           direct delivery                            true: beneficiary was paid in this tx
OK           receipt names the origin tx we cited       matches
OK           release used the proof from hop 4          same eventId
OK           event id is this origin log                eventIdOf(84532, emitter, origin tx, log 15)
OK           commitment and proof share the key         keyId 0x279afe26e335..
OK           commitment id is this origin's key         commitmentIdOf(84532, emitter, key, sponsor 0xe2959b9fe3a896545e0e19b254fd42c4f63abf6e, topic 0x625b63217b..)
OK           state delta (beneficiary balance)          +1000000  (3000000 -> 4000000)  equals the receipt's payout
OK         6 gate trusts exactly this watch             0x6E6497DAd942B340807803B5a051812c79116187
OK           watch points at this gate                  0xFebD2ed534D6180fE77902C3A4DDd23B2AAc7BC5

ORIGIN: REAL ORIGIN (SAGA_DESK recorded in deployments/origins.env)
RESULT: every hop verified from chain state.
```

## saga-s3-recovered.txt

[Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/evidence/native/saga-s3-recovered.txt)

```text
# Wrackline evidence readback
# generated: 2026-12-05T08:18:04Z   origin: decided from chain state (see the ORIGIN row and the last line)
# RPCs: sepolia https://ethereum-sepolia-rpc.publicnode.com  base https://sepolia.base.org  lasna https://lasna-rpc.rnk.dev

STATUS     HOP                                          READBACK
------     ---                                          --------
OK         0 origin (base) RPC chain id                 84532
OK         0 Lasna RPC chain id                         5318007
OK         1 origin tx (base, chain 84532)              success, block 67684042
OK           origin event emitted                       by 0xbbf2367212a3f9ad0e402343ef2394fca5a468ef, key 0xad82536ce5aa.., log index 1
OK           emitter is one of the watch's origins      0xbbf2367212a3f9ad0e402343ef2394fca5a468ef on chain 84532, topic 0x0f94649b9b..
OK           ORIGIN                                     REAL ORIGIN (SAGA_DESK recorded in deployments/origins.env)
OK         2 reactive tx (Lasna 5318007)                success
OK           watch Seen this origin tx                  Seen(chain 84532, 0xbbf2367212a3f9ad0e402343ef2394fca5a468ef, txHash = origin tx)
OK           watch Requested a callback for it          Requested(key 0xad82536ce5aa.., chain 84532, origin tx, log index 1)
OK           CallbackRequest emitted by system contract 1 request(s)
NOTE       3 system contract getCallbacks record        empty. NOT used as the delivery proof: it stayed empty for deliveries that hop 4 shows went through the proxy. The docs say empty means 'not recorded yet'. Delivery is proven by the proxy row below.
OK         4 callback tx (Base Sepolia 84532)           success, block 67684047
OK           delivered through the callback proxy       to proxy 0x476F44b11F5C942c58f4c8E3d0300E5710743585, deliverCallback(0x8d1f0fa1), sent by 0xf9f61c1d3325e2d4abb55dd9e0db84f7a0d914b0, tx gas limit 400000
OK           Proven event from the gate                 event 0x3e854a0a3fdc.. key 0xe48846929424.. topic0 0x0f94649b9b.., origin amount 3000000
OK           proof names the origin tx we cited         matches
OK           proof's event id is this origin log        eventIdOf(84532, emitter, origin tx, log 1)
OK           proof's key id is this origin's key        keyIdOf(84532, emitter, key)
OK           proof's outcome (topic0) is the origin event's 0x0f94649b9b..
OK           the gate holds the proof now               routed(eventId) = true
OK         5 release tx (Base Sepolia 84532)            success, block 67684058
OK           release came after the proof               block 67684058 >= callback block 67684047
OK           Wracklined receipt from the gate           commitment 0xdecb7c177c8e.. event 0x3e854a0a3fdc..
OK           beneficiary / token / payout               0x1d771ec828755949f4d3701647667f1f17051239  token 0x0cdbe0eaaafa57eb60fb3f1a3a5ef82b080bcf38  payout 1000000
OK           origin amount reported                     3000000 (origin units, NOT the payout)
OK           direct delivery                            true: beneficiary was paid in this tx
OK           receipt names the origin tx we cited       matches
OK           release used the proof from hop 4          same eventId
OK           event id is this origin log                eventIdOf(84532, emitter, origin tx, log 1)
OK           commitment and proof share the key         keyId 0xe48846929424..
OK           commitment id is this origin's key         commitmentIdOf(84532, emitter, key, sponsor 0xe2959b9fe3a896545e0e19b254fd42c4f63abf6e, topic 0x0f94649b9b..)
OK           state delta (beneficiary balance)          +1000000  (4000000 -> 5000000)  equals the receipt's payout
OK         6 gate trusts exactly this watch             0x6E6497DAd942B340807803B5a051812c79116187
OK           watch points at this gate                  0xFebD2ed534D6180fE77902C3A4DDd23B2AAc7BC5

ORIGIN: REAL ORIGIN (SAGA_DESK recorded in deployments/origins.env)
RESULT: every hop verified from chain state.
```

## saga-s4-rolledback.txt

[Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/evidence/native/saga-s4-rolledback.txt)

```text
# Wrackline evidence readback
# generated: 2026-12-05T08:43:16Z   origin: decided from chain state (see the ORIGIN row and the last line)
# RPCs: sepolia https://ethereum-sepolia-rpc.publicnode.com  base https://sepolia.base.org  lasna https://lasna-rpc.rnk.dev

STATUS     HOP                                          READBACK
------     ---                                          --------
OK         0 origin (base) RPC chain id                 84532
OK         0 Lasna RPC chain id                         5318007
OK         1 origin tx (base, chain 84532)              success, block 67691602
OK           origin event emitted                       by 0xbbf2367212a3f9ad0e402343ef2394fca5a468ef, key 0xdb2435c9f98c.., log index 21
OK           emitter is one of the watch's origins      0xbbf2367212a3f9ad0e402343ef2394fca5a468ef on chain 84532, topic 0x625b63217b..
OK           ORIGIN                                     REAL ORIGIN (SAGA_DESK recorded in deployments/origins.env)
OK         2 reactive tx (Lasna 5318007)                success
OK           watch Seen this origin tx                  Seen(chain 84532, 0xbbf2367212a3f9ad0e402343ef2394fca5a468ef, txHash = origin tx)
OK           watch Requested a callback for it          Requested(key 0xdb2435c9f98c.., chain 84532, origin tx, log index 21)
OK           CallbackRequest emitted by system contract 1 request(s)
NOTE       3 system contract getCallbacks record        empty. NOT used as the delivery proof: it stayed empty for deliveries that hop 4 shows went through the proxy. The docs say empty means 'not recorded yet'. Delivery is proven by the proxy row below.
OK         4 callback tx (Base Sepolia 84532)           success, block 67691610
OK           delivered through the callback proxy       to proxy 0x476F44b11F5C942c58f4c8E3d0300E5710743585, deliverCallback(0x8d1f0fa1), sent by 0xf9f61c1d3325e2d4abb55dd9e0db84f7a0d914b0, tx gas limit 400000
OK           Proven event from the gate                 event 0x08b776ffde70.. key 0x53798928226c.. topic0 0x625b63217b.., origin amount 3000000
OK           proof names the origin tx we cited         matches
OK           proof's event id is this origin log        eventIdOf(84532, emitter, origin tx, log 21)
OK           proof's key id is this origin's key        keyIdOf(84532, emitter, key)
OK           proof's outcome (topic0) is the origin event's 0x625b63217b..
OK           the gate holds the proof now               routed(eventId) = true
OK         5 release tx (Base Sepolia 84532)            success, block 67691618
OK           release came after the proof               block 67691618 >= callback block 67691610
OK           Wracklined receipt from the gate           commitment 0x3927bdec589a.. event 0x08b776ffde70..
OK           beneficiary / token / payout               0x1d771ec828755949f4d3701647667f1f17051239  token 0x0cdbe0eaaafa57eb60fb3f1a3a5ef82b080bcf38  payout 1000000
OK           origin amount reported                     3000000 (origin units, NOT the payout)
OK           direct delivery                            true: beneficiary was paid in this tx
OK           receipt names the origin tx we cited       matches
OK           release used the proof from hop 4          same eventId
OK           event id is this origin log                eventIdOf(84532, emitter, origin tx, log 21)
OK           commitment and proof share the key         keyId 0x53798928226c..
OK           commitment id is this origin's key         commitmentIdOf(84532, emitter, key, sponsor 0xe2959b9fe3a896545e0e19b254fd42c4f63abf6e, topic 0x625b63217b..)
OK           state delta (beneficiary balance)          +1000000  (8000000 -> 9000000)  equals the receipt's payout
OK         6 gate trusts exactly this watch             0x6E6497DAd942B340807803B5a051812c79116187
OK           watch points at this gate                  0xFebD2ed534D6180fE77902C3A4DDd23B2AAc7BC5

ORIGIN: REAL ORIGIN (SAGA_DESK recorded in deployments/origins.env)
RESULT: every hop verified from chain state.
```

## saga-s5-recovered.txt

[Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/evidence/native/saga-s5-recovered.txt)

```text
# Wrackline evidence readback
# generated: 2026-12-05T08:44:36Z   origin: decided from chain state (see the ORIGIN row and the last line)
# RPCs: sepolia https://ethereum-sepolia-rpc.publicnode.com  base https://sepolia.base.org  lasna https://lasna-rpc.rnk.dev

STATUS     HOP                                          READBACK
------     ---                                          --------
OK         0 origin (base) RPC chain id                 84532
OK         0 Lasna RPC chain id                         5318007
OK         1 origin tx (base, chain 84532)              success, block 67691991
OK           origin event emitted                       by 0xbbf2367212a3f9ad0e402343ef2394fca5a468ef, key 0xcff8591a62a9.., log index 10
OK           emitter is one of the watch's origins      0xbbf2367212a3f9ad0e402343ef2394fca5a468ef on chain 84532, topic 0x0f94649b9b..
OK           ORIGIN                                     REAL ORIGIN (SAGA_DESK recorded in deployments/origins.env)
OK         2 reactive tx (Lasna 5318007)                success
OK           watch Seen this origin tx                  Seen(chain 84532, 0xbbf2367212a3f9ad0e402343ef2394fca5a468ef, txHash = origin tx)
OK           watch Requested a callback for it          Requested(key 0xcff8591a62a9.., chain 84532, origin tx, log index 10)
OK           CallbackRequest emitted by system contract 1 request(s)
NOTE       3 system contract getCallbacks record        empty. NOT used as the delivery proof: it stayed empty for deliveries that hop 4 shows went through the proxy. The docs say empty means 'not recorded yet'. Delivery is proven by the proxy row below.
OK         4 callback tx (Base Sepolia 84532)           success, block 67691996
OK           delivered through the callback proxy       to proxy 0x476F44b11F5C942c58f4c8E3d0300E5710743585, deliverCallback(0x8d1f0fa1), sent by 0xf9f61c1d3325e2d4abb55dd9e0db84f7a0d914b0, tx gas limit 400000
OK           Proven event from the gate                 event 0x22adc9e13c6c.. key 0x0c34d78e1c63.. topic0 0x0f94649b9b.., origin amount 3000000
OK           proof names the origin tx we cited         matches
OK           proof's event id is this origin log        eventIdOf(84532, emitter, origin tx, log 10)
OK           proof's key id is this origin's key        keyIdOf(84532, emitter, key)
OK           proof's outcome (topic0) is the origin event's 0x0f94649b9b..
OK           the gate holds the proof now               routed(eventId) = true
OK         5 release tx (Base Sepolia 84532)            success, block 67692019
OK           release came after the proof               block 67692019 >= callback block 67691996
OK           Wracklined receipt from the gate           commitment 0x3c0bb9d88c4f.. event 0x22adc9e13c6c..
OK           beneficiary / token / payout               0x1d771ec828755949f4d3701647667f1f17051239  token 0x0cdbe0eaaafa57eb60fb3f1a3a5ef82b080bcf38  payout 1000000
OK           origin amount reported                     3000000 (origin units, NOT the payout)
OK           direct delivery                            true: beneficiary was paid in this tx
OK           receipt names the origin tx we cited       matches
OK           release used the proof from hop 4          same eventId
OK           event id is this origin log                eventIdOf(84532, emitter, origin tx, log 10)
OK           commitment and proof share the key         keyId 0x0c34d78e1c63..
OK           commitment id is this origin's key         commitmentIdOf(84532, emitter, key, sponsor 0xe2959b9fe3a896545e0e19b254fd42c4f63abf6e, topic 0x0f94649b9b..)
OK           state delta (beneficiary balance)          +1000000  (10000000 -> 11000000)  equals the receipt's payout
OK         6 gate trusts exactly this watch             0x6E6497DAd942B340807803B5a051812c79116187
OK           watch points at this gate                  0xFebD2ed534D6180fE77902C3A4DDd23B2AAc7BC5

ORIGIN: REAL ORIGIN (SAGA_DESK recorded in deployments/origins.env)
RESULT: every hop verified from chain state.
```

## saga-s6-recovered.txt

[Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/evidence/native/saga-s6-recovered.txt)

```text
# Wrackline evidence readback
# generated: 2026-12-05T10:56:03Z   origin: decided from chain state (see the ORIGIN row and the last line)
# RPCs: sepolia https://ethereum-sepolia-rpc.publicnode.com  base https://sepolia.base.org  lasna https://lasna-rpc.rnk.dev

STATUS     HOP                                          READBACK
------     ---                                          --------
OK         0 origin (base) RPC chain id                 84532
OK         0 Lasna RPC chain id                         5318007
OK         1 origin tx (base, chain 84532)              success, block 67731428
OK           origin event emitted                       by 0xbbf2367212a3f9ad0e402343ef2394fca5a468ef, key 0xd31e7c30c9d6.., log index 6
OK           emitter is one of the watch's origins      0xbbf2367212a3f9ad0e402343ef2394fca5a468ef on chain 84532, topic 0x0f94649b9b..
OK           ORIGIN                                     REAL ORIGIN (SAGA_DESK recorded in deployments/origins.env)
OK         2 reactive tx (Lasna 5318007)                success
OK           watch Seen this origin tx                  Seen(chain 84532, 0xbbf2367212a3f9ad0e402343ef2394fca5a468ef, txHash = origin tx)
OK           watch Requested a callback for it          Requested(key 0xd31e7c30c9d6.., chain 84532, origin tx, log index 6)
OK           CallbackRequest emitted by system contract 1 request(s)
NOTE       3 system contract getCallbacks record        empty. NOT used as the delivery proof: it stayed empty for deliveries that hop 4 shows went through the proxy. The docs say empty means 'not recorded yet'. Delivery is proven by the proxy row below.
OK         4 callback tx (Base Sepolia 84532)           success, block 67731432
OK           delivered through the callback proxy       to proxy 0x476F44b11F5C942c58f4c8E3d0300E5710743585, deliverCallback(0x8d1f0fa1), sent by 0xf9f61c1d3325e2d4abb55dd9e0db84f7a0d914b0, tx gas limit 400000
OK           Proven event from the gate                 event 0x984a20d855b2.. key 0x032c461c1167.. topic0 0x0f94649b9b.., origin amount 3000000
OK           proof names the origin tx we cited         matches
OK           proof's event id is this origin log        eventIdOf(84532, emitter, origin tx, log 6)
OK           proof's key id is this origin's key        keyIdOf(84532, emitter, key)
OK           proof's outcome (topic0) is the origin event's 0x0f94649b9b..
OK           the gate holds the proof now               routed(eventId) = true
OK         5 release tx (Base Sepolia 84532)            success, block 67731456
OK           release came after the proof               block 67731456 >= callback block 67731432
OK           Wracklined receipt from the gate           commitment 0xe83f18f5ad73.. event 0x984a20d855b2..
OK           beneficiary / token / payout               0x1d771ec828755949f4d3701647667f1f17051239  token 0x0cdbe0eaaafa57eb60fb3f1a3a5ef82b080bcf38  payout 1000000
OK           origin amount reported                     3000000 (origin units, NOT the payout)
OK           direct delivery                            true: beneficiary was paid in this tx
OK           receipt names the origin tx we cited       matches
OK           release used the proof from hop 4          same eventId
OK           event id is this origin log                eventIdOf(84532, emitter, origin tx, log 6)
OK           commitment and proof share the key         keyId 0x032c461c1167..
OK           commitment id is this origin's key         commitmentIdOf(84532, emitter, key, sponsor 0xe2959b9fe3a896545e0e19b254fd42c4f63abf6e, topic 0x0f94649b9b..)
OK           state delta (beneficiary balance)          +1000000  (13000000 -> 14000000)  equals the receipt's payout
OK         6 gate trusts exactly this watch             0x1D784B10677e87E3E934a3aa688E86fB536c382d
OK           watch points at this gate                  0x019456E316cEb84FC733570fA567c34fb2E4d183

ORIGIN: REAL ORIGIN (SAGA_DESK recorded in deployments/origins.env)
RESULT: every hop verified from chain state.
```

## settle-n1.txt

[Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/evidence/native/settle-n1.txt)

```text
# Wrackline evidence readback
# generated: 2026-12-05T08:14:56Z   origin: decided from chain state (see the ORIGIN row and the last line)
# RPCs: sepolia https://ethereum-sepolia-rpc.publicnode.com  base https://sepolia.base.org  lasna https://lasna-rpc.rnk.dev

STATUS     HOP                                          READBACK
------     ---                                          --------
OK         0 origin (sepolia) RPC chain id              11155111
OK         0 Lasna RPC chain id                         5318007
OK         0 Base Sepolia RPC chain id                  84532
OK         1 origin tx (sepolia, chain 11155111)        success, block 12274802
OK           origin event emitted                       by 0x77564e496aa2a2fad35851d6fb7c9f1160b3b637, key 0x9fdd1ca8ed22.., log index 28
OK           emitter is one of the watch's origins      0x77564e496aa2a2fad35851d6fb7c9f1160b3b637 on chain 11155111, topic 0xba820109c5..
OK           ORIGIN                                     REAL ORIGIN (SETTLEMENT_DESK recorded in deployments/origins.env)
OK         2 reactive tx (Lasna 5318007)                success
OK           watch Seen this origin tx                  Seen(chain 11155111, 0x77564e496aa2a2fad35851d6fb7c9f1160b3b637, txHash = origin tx)
OK           watch Requested a callback for it          Requested(key 0x9fdd1ca8ed22.., chain 11155111, origin tx, log index 28)
OK           CallbackRequest emitted by system contract 1 request(s)
NOTE       3 system contract getCallbacks record        empty. NOT used as the delivery proof: it stayed empty for deliveries that hop 4 shows went through the proxy. The docs say empty means 'not recorded yet'. Delivery is proven by the proxy row below.
OK         4 callback tx (Base Sepolia 84532)           success, block 67683047
OK           delivered through the callback proxy       to proxy 0x476F44b11F5C942c58f4c8E3d0300E5710743585, deliverCallback(0x8d1f0fa1), sent by 0xf9f61c1d3325e2d4abb55dd9e0db84f7a0d914b0, tx gas limit 400000
OK           Proven event from the gate                 event 0x2764a44f881c.. key 0x50b0f6aee3a4.. topic0 0xba820109c5.., origin amount 2500000
OK           proof names the origin tx we cited         matches
OK           proof's event id is this origin log        eventIdOf(11155111, emitter, origin tx, log 28)
OK           proof's key id is this origin's key        keyIdOf(11155111, emitter, key)
OK           proof's outcome (topic0) is the origin event's 0xba820109c5..
OK           the gate holds the proof now               routed(eventId) = true
OK         5 release tx (Base Sepolia 84532)            success, block 67683139
OK           release came after the proof               block 67683139 >= callback block 67683047
OK           Wracklined receipt from the gate           commitment 0x318aefbd31fd.. event 0x2764a44f881c..
OK           beneficiary / token / payout               0x1d771ec828755949f4d3701647667f1f17051239  token 0x0cdbe0eaaafa57eb60fb3f1a3a5ef82b080bcf38  payout 1000000
OK           origin amount reported                     2500000 (origin units, NOT the payout)
OK           direct delivery                            true: beneficiary was paid in this tx
OK           receipt names the origin tx we cited       matches
OK           release used the proof from hop 4          same eventId
OK           event id is this origin log                eventIdOf(11155111, emitter, origin tx, log 28)
OK           commitment and proof share the key         keyId 0x50b0f6aee3a4..
OK           commitment id is this origin's key         commitmentIdOf(11155111, emitter, key, sponsor 0xe2959b9fe3a896545e0e19b254fd42c4f63abf6e, topic 0x0000000000..)
OK           state delta (beneficiary balance)          +1000000  (0 -> 1000000)  equals the receipt's payout
OK         6 gate trusts exactly this watch             0x6E6497DAd942B340807803B5a051812c79116187
OK           watch points at this gate                  0xFebD2ed534D6180fE77902C3A4DDd23B2AAc7BC5

ORIGIN: REAL ORIGIN (SETTLEMENT_DESK recorded in deployments/origins.env)
RESULT: every hop verified from chain state.
```

## settle-n3.txt

[Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/evidence/native/settle-n3.txt)

```text
# Wrackline evidence readback
# generated: 2026-12-05T08:16:42Z   origin: decided from chain state (see the ORIGIN row and the last line)
# RPCs: sepolia https://ethereum-sepolia-rpc.publicnode.com  base https://sepolia.base.org  lasna https://lasna-rpc.rnk.dev

STATUS     HOP                                          READBACK
------     ---                                          --------
OK         0 origin (sepolia) RPC chain id              11155111
OK         0 Lasna RPC chain id                         5318007
OK         0 Base Sepolia RPC chain id                  84532
OK         1 origin tx (sepolia, chain 11155111)        success, block 12274811
OK           origin event emitted                       by 0x77564e496aa2a2fad35851d6fb7c9f1160b3b637, key 0x1c63b5658479.., log index 424
OK           emitter is one of the watch's origins      0x77564e496aa2a2fad35851d6fb7c9f1160b3b637 on chain 11155111, topic 0xba820109c5..
OK           ORIGIN                                     REAL ORIGIN (SETTLEMENT_DESK recorded in deployments/origins.env)
OK         2 reactive tx (Lasna 5318007)                success
OK           watch Seen this origin tx                  Seen(chain 11155111, 0x77564e496aa2a2fad35851d6fb7c9f1160b3b637, txHash = origin tx)
OK           watch Requested a callback for it          Requested(key 0x1c63b5658479.., chain 11155111, origin tx, log index 424)
OK           CallbackRequest emitted by system contract 1 request(s)
NOTE       3 system contract getCallbacks record        empty. NOT used as the delivery proof: it stayed empty for deliveries that hop 4 shows went through the proxy. The docs say empty means 'not recorded yet'. Delivery is proven by the proxy row below.
OK         4 callback tx (Base Sepolia 84532)           success, block 67683645
OK           delivered through the callback proxy       to proxy 0x476F44b11F5C942c58f4c8E3d0300E5710743585, deliverCallback(0x8d1f0fa1), sent by 0xf9f61c1d3325e2d4abb55dd9e0db84f7a0d914b0, tx gas limit 400000
OK           Proven event from the gate                 event 0x3a760a74917a.. key 0xc6d37f5b1236.. topic0 0xba820109c5.., origin amount 2500000
OK           proof names the origin tx we cited         matches
OK           proof's event id is this origin log        eventIdOf(11155111, emitter, origin tx, log 424)
OK           proof's key id is this origin's key        keyIdOf(11155111, emitter, key)
OK           proof's outcome (topic0) is the origin event's 0xba820109c5..
OK           the gate holds the proof now               routed(eventId) = true
OK         5 release tx (Base Sepolia 84532)            success, block 67683652
OK           release came after the proof               block 67683652 >= callback block 67683645
OK           Wracklined receipt from the gate           commitment 0xa84bf28ac5ea.. event 0x3a760a74917a..
OK           beneficiary / token / payout               0x1d771ec828755949f4d3701647667f1f17051239  token 0x0cdbe0eaaafa57eb60fb3f1a3a5ef82b080bcf38  payout 1000000
OK           origin amount reported                     2500000 (origin units, NOT the payout)
OK           direct delivery                            true: beneficiary was paid in this tx
OK           receipt names the origin tx we cited       matches
OK           release used the proof from hop 4          same eventId
OK           event id is this origin log                eventIdOf(11155111, emitter, origin tx, log 424)
OK           commitment and proof share the key         keyId 0xc6d37f5b1236..
OK           commitment id is this origin's key         commitmentIdOf(11155111, emitter, key, sponsor 0xe2959b9fe3a896545e0e19b254fd42c4f63abf6e, topic 0x0000000000..)
OK           state delta (beneficiary balance)          +1000000  (1000000 -> 2000000)  equals the receipt's payout
OK         6 gate trusts exactly this watch             0x6E6497DAd942B340807803B5a051812c79116187
OK           watch points at this gate                  0xFebD2ed534D6180fE77902C3A4DDd23B2AAc7BC5

ORIGIN: REAL ORIGIN (SETTLEMENT_DESK recorded in deployments/origins.env)
RESULT: every hop verified from chain state.
```

## settle-n4.txt

[Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/evidence/native/settle-n4.txt)

```text
# Wrackline evidence readback
# generated: 2026-12-05T08:41:56Z   origin: decided from chain state (see the ORIGIN row and the last line)
# RPCs: sepolia https://ethereum-sepolia-rpc.publicnode.com  base https://sepolia.base.org  lasna https://lasna-rpc.rnk.dev

STATUS     HOP                                          READBACK
------     ---                                          --------
OK         0 origin (sepolia) RPC chain id              11155111
OK         0 Lasna RPC chain id                         5318007
OK         0 Base Sepolia RPC chain id                  84532
OK         1 origin tx (sepolia, chain 11155111)        success, block 12274925
OK           origin event emitted                       by 0x77564e496aa2a2fad35851d6fb7c9f1160b3b637, key 0x00ced7776b05.., log index 141
OK           emitter is one of the watch's origins      0x77564e496aa2a2fad35851d6fb7c9f1160b3b637 on chain 11155111, topic 0xba820109c5..
OK           ORIGIN                                     REAL ORIGIN (SETTLEMENT_DESK recorded in deployments/origins.env)
OK         2 reactive tx (Lasna 5318007)                success
OK           watch Seen this origin tx                  Seen(chain 11155111, 0x77564e496aa2a2fad35851d6fb7c9f1160b3b637, txHash = origin tx)
OK           watch Requested a callback for it          Requested(key 0x00ced7776b05.., chain 11155111, origin tx, log index 141)
OK           CallbackRequest emitted by system contract 1 request(s)
NOTE       3 system contract getCallbacks record        empty. NOT used as the delivery proof: it stayed empty for deliveries that hop 4 shows went through the proxy. The docs say empty means 'not recorded yet'. Delivery is proven by the proxy row below.
OK         4 callback tx (Base Sepolia 84532)           success, block 67691209
OK           delivered through the callback proxy       to proxy 0x476F44b11F5C942c58f4c8E3d0300E5710743585, deliverCallback(0x8d1f0fa1), sent by 0xf9f61c1d3325e2d4abb55dd9e0db84f7a0d914b0, tx gas limit 400000
OK           Proven event from the gate                 event 0xce0feac5e776.. key 0x4082378ba4d8.. topic0 0xba820109c5.., origin amount 2500000
OK           proof names the origin tx we cited         matches
OK           proof's event id is this origin log        eventIdOf(11155111, emitter, origin tx, log 141)
OK           proof's key id is this origin's key        keyIdOf(11155111, emitter, key)
OK           proof's outcome (topic0) is the origin event's 0xba820109c5..
OK           the gate holds the proof now               routed(eventId) = true
OK         5 release tx (Base Sepolia 84532)            success, block 67691236
OK           release came after the proof               block 67691236 >= callback block 67691209
OK           Wracklined receipt from the gate           commitment 0x1d3bc9d00282.. event 0xce0feac5e776..
OK           beneficiary / token / payout               0x1d771ec828755949f4d3701647667f1f17051239  token 0x0cdbe0eaaafa57eb60fb3f1a3a5ef82b080bcf38  payout 1000000
OK           origin amount reported                     2500000 (origin units, NOT the payout)
OK           direct delivery                            true: beneficiary was paid in this tx
OK           receipt names the origin tx we cited       matches
OK           release used the proof from hop 4          same eventId
OK           event id is this origin log                eventIdOf(11155111, emitter, origin tx, log 141)
OK           commitment and proof share the key         keyId 0x4082378ba4d8..
OK           commitment id is this origin's key         commitmentIdOf(11155111, emitter, key, sponsor 0xe2959b9fe3a896545e0e19b254fd42c4f63abf6e, topic 0x0000000000..)
OK           state delta (beneficiary balance)          +1000000  (6000000 -> 7000000)  equals the receipt's payout
OK         6 gate trusts exactly this watch             0x6E6497DAd942B340807803B5a051812c79116187
OK           watch points at this gate                  0xFebD2ed534D6180fE77902C3A4DDd23B2AAc7BC5

ORIGIN: REAL ORIGIN (SETTLEMENT_DESK recorded in deployments/origins.env)
RESULT: every hop verified from chain state.
```

## settle-n5.txt

[Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/evidence/native/settle-n5.txt)

```text
# Wrackline evidence readback
# generated: 2026-12-05T08:42:55Z   origin: decided from chain state (see the ORIGIN row and the last line)
# RPCs: sepolia https://ethereum-sepolia-rpc.publicnode.com  base https://sepolia.base.org  lasna https://lasna-rpc.rnk.dev

STATUS     HOP                                          READBACK
------     ---                                          --------
OK         0 origin (sepolia) RPC chain id              11155111
OK         0 Lasna RPC chain id                         5318007
OK         0 Base Sepolia RPC chain id                  84532
OK         1 origin tx (sepolia, chain 11155111)        success, block 12274929
OK           origin event emitted                       by 0x77564e496aa2a2fad35851d6fb7c9f1160b3b637, key 0x74997321c8dc.., log index 116
OK           emitter is one of the watch's origins      0x77564e496aa2a2fad35851d6fb7c9f1160b3b637 on chain 11155111, topic 0xba820109c5..
OK           ORIGIN                                     REAL ORIGIN (SETTLEMENT_DESK recorded in deployments/origins.env)
OK         2 reactive tx (Lasna 5318007)                success
OK           watch Seen this origin tx                  Seen(chain 11155111, 0x77564e496aa2a2fad35851d6fb7c9f1160b3b637, txHash = origin tx)
OK           watch Requested a callback for it          Requested(key 0x74997321c8dc.., chain 11155111, origin tx, log index 116)
OK           CallbackRequest emitted by system contract 1 request(s)
NOTE       3 system contract getCallbacks record        empty. NOT used as the delivery proof: it stayed empty for deliveries that hop 4 shows went through the proxy. The docs say empty means 'not recorded yet'. Delivery is proven by the proxy row below.
OK         4 callback tx (Base Sepolia 84532)           success, block 67691505
OK           delivered through the callback proxy       to proxy 0x476F44b11F5C942c58f4c8E3d0300E5710743585, deliverCallback(0x8d1f0fa1), sent by 0xf9f61c1d3325e2d4abb55dd9e0db84f7a0d914b0, tx gas limit 400000
OK           Proven event from the gate                 event 0x94f5951b97c8.. key 0xef6a7762c838.. topic0 0xba820109c5.., origin amount 2500000
OK           proof names the origin tx we cited         matches
OK           proof's event id is this origin log        eventIdOf(11155111, emitter, origin tx, log 116)
OK           proof's key id is this origin's key        keyIdOf(11155111, emitter, key)
OK           proof's outcome (topic0) is the origin event's 0xba820109c5..
OK           the gate holds the proof now               routed(eventId) = true
OK         5 release tx (Base Sepolia 84532)            success, block 67691514
OK           release came after the proof               block 67691514 >= callback block 67691505
OK           Wracklined receipt from the gate           commitment 0x592666c0ffca.. event 0x94f5951b97c8..
OK           beneficiary / token / payout               0x1d771ec828755949f4d3701647667f1f17051239  token 0x0cdbe0eaaafa57eb60fb3f1a3a5ef82b080bcf38  payout 1000000
OK           origin amount reported                     2500000 (origin units, NOT the payout)
OK           direct delivery                            true: beneficiary was paid in this tx
OK           receipt names the origin tx we cited       matches
OK           release used the proof from hop 4          same eventId
OK           event id is this origin log                eventIdOf(11155111, emitter, origin tx, log 116)
OK           commitment and proof share the key         keyId 0xef6a7762c838..
OK           commitment id is this origin's key         commitmentIdOf(11155111, emitter, key, sponsor 0xe2959b9fe3a896545e0e19b254fd42c4f63abf6e, topic 0x0000000000..)
OK           state delta (beneficiary balance)          +1000000  (7000000 -> 8000000)  equals the receipt's payout
OK         6 gate trusts exactly this watch             0x6E6497DAd942B340807803B5a051812c79116187
OK           watch points at this gate                  0xFebD2ed534D6180fE77902C3A4DDd23B2AAc7BC5

ORIGIN: REAL ORIGIN (SETTLEMENT_DESK recorded in deployments/origins.env)
RESULT: every hop verified from chain state.
```

## settle-n6.txt

[Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/evidence/native/settle-n6.txt)

```text
# Wrackline evidence readback
# generated: 2026-12-05T08:44:08Z   origin: decided from chain state (see the ORIGIN row and the last line)
# RPCs: sepolia https://ethereum-sepolia-rpc.publicnode.com  base https://sepolia.base.org  lasna https://lasna-rpc.rnk.dev

STATUS     HOP                                          READBACK
------     ---                                          --------
OK         0 origin (sepolia) RPC chain id              11155111
OK         0 Lasna RPC chain id                         5318007
OK         0 Base Sepolia RPC chain id                  84532
OK         1 origin tx (sepolia, chain 11155111)        success, block 12274935
OK           origin event emitted                       by 0x77564e496aa2a2fad35851d6fb7c9f1160b3b637, key 0x2edb51ab166f.., log index 143
OK           emitter is one of the watch's origins      0x77564e496aa2a2fad35851d6fb7c9f1160b3b637 on chain 11155111, topic 0xba820109c5..
OK           ORIGIN                                     REAL ORIGIN (SETTLEMENT_DESK recorded in deployments/origins.env)
OK         2 reactive tx (Lasna 5318007)                success
OK           watch Seen this origin tx                  Seen(chain 11155111, 0x77564e496aa2a2fad35851d6fb7c9f1160b3b637, txHash = origin tx)
OK           watch Requested a callback for it          Requested(key 0x2edb51ab166f.., chain 11155111, origin tx, log index 143)
OK           CallbackRequest emitted by system contract 1 request(s)
NOTE       3 system contract getCallbacks record        empty. NOT used as the delivery proof: it stayed empty for deliveries that hop 4 shows went through the proxy. The docs say empty means 'not recorded yet'. Delivery is proven by the proxy row below.
OK         4 callback tx (Base Sepolia 84532)           success, block 67691866
OK           delivered through the callback proxy       to proxy 0x476F44b11F5C942c58f4c8E3d0300E5710743585, deliverCallback(0x8d1f0fa1), sent by 0xf9f61c1d3325e2d4abb55dd9e0db84f7a0d914b0, tx gas limit 400000
OK           Proven event from the gate                 event 0x2050a3ec1137.. key 0x31c961571ad2.. topic0 0xba820109c5.., origin amount 2500000
OK           proof names the origin tx we cited         matches
OK           proof's event id is this origin log        eventIdOf(11155111, emitter, origin tx, log 143)
OK           proof's key id is this origin's key        keyIdOf(11155111, emitter, key)
OK           proof's outcome (topic0) is the origin event's 0xba820109c5..
OK           the gate holds the proof now               routed(eventId) = true
OK         5 release tx (Base Sepolia 84532)            success, block 67691889
OK           release came after the proof               block 67691889 >= callback block 67691866
OK           Wracklined receipt from the gate           commitment 0x1d8e2e7eb4d4.. event 0x2050a3ec1137..
OK           beneficiary / token / payout               0x1d771ec828755949f4d3701647667f1f17051239  token 0x0cdbe0eaaafa57eb60fb3f1a3a5ef82b080bcf38  payout 1000000
OK           origin amount reported                     2500000 (origin units, NOT the payout)
OK           direct delivery                            true: beneficiary was paid in this tx
OK           receipt names the origin tx we cited       matches
OK           release used the proof from hop 4          same eventId
OK           event id is this origin log                eventIdOf(11155111, emitter, origin tx, log 143)
OK           commitment and proof share the key         keyId 0x31c961571ad2..
OK           commitment id is this origin's key         commitmentIdOf(11155111, emitter, key, sponsor 0xe2959b9fe3a896545e0e19b254fd42c4f63abf6e, topic 0x0000000000..)
OK           state delta (beneficiary balance)          +1000000  (9000000 -> 10000000)  equals the receipt's payout
OK         6 gate trusts exactly this watch             0x6E6497DAd942B340807803B5a051812c79116187
OK           watch points at this gate                  0xFebD2ed534D6180fE77902C3A4DDd23B2AAc7BC5

ORIGIN: REAL ORIGIN (SETTLEMENT_DESK recorded in deployments/origins.env)
RESULT: every hop verified from chain state.
```

## settle-n7.txt

[Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/evidence/native/settle-n7.txt)

```text
# Wrackline evidence readback
# generated: 2026-12-05T10:55:41Z   origin: decided from chain state (see the ORIGIN row and the last line)
# RPCs: sepolia https://ethereum-sepolia-rpc.publicnode.com  base https://sepolia.base.org  lasna https://lasna-rpc.rnk.dev

STATUS     HOP                                          READBACK
------     ---                                          --------
OK         0 origin (sepolia) RPC chain id              11155111
OK         0 Lasna RPC chain id                         5318007
OK         0 Base Sepolia RPC chain id                  84532
OK         1 origin tx (sepolia, chain 11155111)        success, block 12275524
OK           origin event emitted                       by 0x2e8df9faa9ba703fa63fcf055c53e36105718376, key 0x03c3f8b73c73.., log index 261
OK           emitter is one of the watch's origins      0x2e8df9faa9ba703fa63fcf055c53e36105718376 on chain 11155111, topic 0xba820109c5..
OK           ORIGIN                                     REAL ORIGIN (SETTLEMENT_DESK recorded in deployments/origins.env)
OK         2 reactive tx (Lasna 5318007)                success
OK           watch Seen this origin tx                  Seen(chain 11155111, 0x2e8df9faa9ba703fa63fcf055c53e36105718376, txHash = origin tx)
OK           watch Requested a callback for it          Requested(key 0x03c3f8b73c73.., chain 11155111, origin tx, log index 261)
OK           CallbackRequest emitted by system contract 1 request(s)
NOTE       3 system contract getCallbacks record        empty. NOT used as the delivery proof: it stayed empty for deliveries that hop 4 shows went through the proxy. The docs say empty means 'not recorded yet'. Delivery is proven by the proxy row below.
OK         4 callback tx (Base Sepolia 84532)           success, block 67731346
OK           delivered through the callback proxy       to proxy 0x476F44b11F5C942c58f4c8E3d0300E5710743585, deliverCallback(0x8d1f0fa1), sent by 0xf9f61c1d3325e2d4abb55dd9e0db84f7a0d914b0, tx gas limit 400000
OK           Proven event from the gate                 event 0x915cd93d3029.. key 0x78d59e6e3a83.. topic0 0xba820109c5.., origin amount 2500000
OK           proof names the origin tx we cited         matches
OK           proof's event id is this origin log        eventIdOf(11155111, emitter, origin tx, log 261)
OK           proof's key id is this origin's key        keyIdOf(11155111, emitter, key)
OK           proof's outcome (topic0) is the origin event's 0xba820109c5..
OK           the gate holds the proof now               routed(eventId) = true
OK         5 release tx (Base Sepolia 84532)            success, block 67731354
OK           release came after the proof               block 67731354 >= callback block 67731346
OK           Wracklined receipt from the gate           commitment 0x1a20c88965b4.. event 0x915cd93d3029..
OK           beneficiary / token / payout               0x1d771ec828755949f4d3701647667f1f17051239  token 0x0cdbe0eaaafa57eb60fb3f1a3a5ef82b080bcf38  payout 1000000
OK           origin amount reported                     2500000 (origin units, NOT the payout)
OK           direct delivery                            true: beneficiary was paid in this tx
OK           receipt names the origin tx we cited       matches
OK           release used the proof from hop 4          same eventId
OK           event id is this origin log                eventIdOf(11155111, emitter, origin tx, log 261)
OK           commitment and proof share the key         keyId 0x78d59e6e3a83..
OK           commitment id is this origin's key         commitmentIdOf(11155111, emitter, key, sponsor 0xe2959b9fe3a896545e0e19b254fd42c4f63abf6e, topic 0x0000000000..)
OK           state delta (beneficiary balance)          +1000000  (12000000 -> 13000000)  equals the receipt's payout
OK         6 gate trusts exactly this watch             0x1D784B10677e87E3E934a3aa688E86fB536c382d
OK           watch points at this gate                  0x019456E316cEb84FC733570fA567c34fb2E4d183

ORIGIN: REAL ORIGIN (SETTLEMENT_DESK recorded in deployments/origins.env)
RESULT: every hop verified from chain state.
```

## First origins, post-audit

The runs of 2026-12-04 on the first settlement and saga origins. Re-run them with the command on [Post-audit runs](post-audit.md#reproduce).

## run-1b-settlement.txt

[Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/evidence/post-audit/run-1b-settlement.txt)

```text
# Wrackline evidence readback
# generated: 2026-12-04T17:46:01Z   origin: decided from chain state (see the ORIGIN row and the last line)
# RPCs: sepolia https://ethereum-sepolia-rpc.publicnode.com  base https://sepolia.base.org  lasna https://lasna-rpc.rnk.dev

STATUS     HOP                                          READBACK
------     ---                                          --------
OK         0 origin (sepolia) RPC chain id              11155111
OK         0 Lasna RPC chain id                         5318007
OK         0 Base Sepolia RPC chain id                  84532
OK         1 origin tx (sepolia, chain 11155111)        success, block 12270860
OK           origin event emitted                       by 0x52ee91df05783b31d5a12a8636c350499fab4316, key 0x59a1bebd62f6.., log index 185
OK           emitter is one of the watch's origins      0x52ee91df05783b31d5a12a8636c350499fab4316 on chain 11155111, topic 0xd06c6eeb16..
OK           ORIGIN                                     REAL ORIGIN (SETTLEMENT_ORIGIN recorded in origins/deployments/live.env)
OK         2 reactive tx (Lasna 5318007)                success
OK           watch Seen this origin tx                  Seen(chain 11155111, 0x52ee91df05783b31d5a12a8636c350499fab4316, txHash = origin tx)
OK           watch Requested a callback for it          Requested(key 0x59a1bebd62f6.., chain 11155111, origin tx, log index 185)
OK           CallbackRequest emitted by system contract 1 request(s)
NOTE       3 system contract getCallbacks record        empty. NOT used as the delivery proof: it stayed empty for deliveries that hop 4 shows went through the proxy. The docs say empty means 'not recorded yet'. Delivery is proven by the proxy row below.
OK         4 callback tx (Base Sepolia 84532)           success, block 67418014
OK           delivered through the callback proxy       to proxy 0x476F44b11F5C942c58f4c8E3d0300E5710743585, deliverCallback(0x8d1f0fa1), sent by 0xf9f61c1d3325e2d4abb55dd9e0db84f7a0d914b0, tx gas limit 400000
OK           Proven event from the gate                 event 0xef929380481f.. key 0x9584e04f2c06.. topic0 0xd06c6eeb16.., origin amount 340000000000000000000000
OK           proof names the origin tx we cited         matches
OK           proof's event id is this origin log        eventIdOf(11155111, emitter, origin tx, log 185)
OK           proof's key id is this origin's key        keyIdOf(11155111, emitter, key)
OK           proof's outcome (topic0) is the origin event's 0xd06c6eeb16..
OK           the gate holds the proof now               routed(eventId) = true
OK         5 release tx (Base Sepolia 84532)            success, block 67422331
OK           release came after the proof               block 67422331 >= callback block 67418014
OK           Wracklined receipt from the gate           commitment 0xa643e1700574.. event 0xef929380481f..
OK           beneficiary / token / payout               0x1d771ec828755949f4d3701647667f1f17051239  token 0x798f07d29c8913266d2ab58f8bcca2e58bc4a271  payout 1500000
OK           origin amount reported                     340000000000000000000000 (origin units, NOT the payout)
OK           direct delivery                            true: beneficiary was paid in this tx
OK           receipt names the origin tx we cited       matches
OK           release used the proof from hop 4          same eventId
OK           event id is this origin log                eventIdOf(11155111, emitter, origin tx, log 185)
OK           commitment and proof share the key         keyId 0x9584e04f2c06..
OK           commitment id is this origin's key         commitmentIdOf(11155111, emitter, key, sponsor 0xe2959b9fe3a896545e0e19b254fd42c4f63abf6e, topic 0x0000000000..)
OK           state delta (beneficiary balance)          +1500000  (7100000 -> 8600000)  equals the receipt's payout
OK         6 gate trusts exactly this watch             0x5374c4dF49A5DfF4469e962Cd3b28867C5e528a2
OK           watch points at this gate                  0x116FaaCe9518EA4e42Fa6fEd50FC238A1a129B07

ORIGIN: REAL ORIGIN (SETTLEMENT_ORIGIN recorded in origins/deployments/live.env)
RESULT: every hop verified from chain state.
```

## run-2b-saga.txt

[Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/evidence/post-audit/run-2b-saga.txt)

```text
# Wrackline evidence readback
# generated: 2026-12-04T17:36:42Z   origin: decided from chain state (see the ORIGIN row and the last line)
# RPCs: sepolia https://ethereum-sepolia-rpc.publicnode.com  base https://sepolia.base.org  lasna https://lasna-rpc.rnk.dev

STATUS     HOP                                          READBACK
------     ---                                          --------
OK         0 origin (base) RPC chain id                 84532
OK         0 Lasna RPC chain id                         5318007
OK         1 origin tx (base, chain 84532)              success, block 67418168
OK           origin event emitted                       by 0x3e371d82d91c9919a41d3e371edf711acf207efe, key 0x0504e6cee1cf.., log index 30
OK           emitter is one of the watch's origins      0x3e371d82d91c9919a41d3e371edf711acf207efe on chain 84532, topic 0x0f94649b9b..
OK           ORIGIN                                     REAL ORIGIN (SAGA_ORIGIN recorded in origins/deployments/live.env)
OK         2 reactive tx (Lasna 5318007)                success
OK           watch Seen this origin tx                  Seen(chain 84532, 0x3e371d82d91c9919a41d3e371edf711acf207efe, txHash = origin tx)
OK           watch Requested a callback for it          Requested(key 0x0504e6cee1cf.., chain 84532, origin tx, log index 30)
OK           CallbackRequest emitted by system contract 1 request(s)
NOTE       3 system contract getCallbacks record        empty. NOT used as the delivery proof: it stayed empty for deliveries that hop 4 shows went through the proxy. The docs say empty means 'not recorded yet'. Delivery is proven by the proxy row below.
OK         4 callback tx (Base Sepolia 84532)           success, block 67418175
OK           delivered through the callback proxy       to proxy 0x476F44b11F5C942c58f4c8E3d0300E5710743585, deliverCallback(0x8d1f0fa1), sent by 0xf9f61c1d3325e2d4abb55dd9e0db84f7a0d914b0, tx gas limit 400000
OK           Proven event from the gate                 event 0xdc36c6375e77.. key 0xc328a944c7f8.. topic0 0x0f94649b9b.., origin amount 114000000
OK           proof names the origin tx we cited         matches
OK           proof's event id is this origin log        eventIdOf(84532, emitter, origin tx, log 30)
OK           proof's key id is this origin's key        keyIdOf(84532, emitter, key)
OK           proof's outcome (topic0) is the origin event's 0x0f94649b9b..
OK           the gate holds the proof now               routed(eventId) = true
OK         5 release tx (Base Sepolia 84532)            success, block 67418511
OK           release came after the proof               block 67418511 >= callback block 67418175
OK           Wracklined receipt from the gate           commitment 0xb6eaf5237e22.. event 0xdc36c6375e77..
OK           beneficiary / token / payout               0x1d771ec828755949f4d3701647667f1f17051239  token 0x798f07d29c8913266d2ab58f8bcca2e58bc4a271  payout 1000000
OK           origin amount reported                     114000000 (origin units, NOT the payout)
OK           direct delivery                            true: beneficiary was paid in this tx
OK           receipt names the origin tx we cited       matches
OK           release used the proof from hop 4          same eventId
OK           event id is this origin log                eventIdOf(84532, emitter, origin tx, log 30)
OK           commitment and proof share the key         keyId 0xc328a944c7f8..
OK           commitment id is this origin's key         commitmentIdOf(84532, emitter, key, sponsor 0xe2959b9fe3a896545e0e19b254fd42c4f63abf6e, topic 0x0f94649b9b..)
OK           state delta (beneficiary balance)          +1000000  (6100000 -> 7100000)  equals the receipt's payout
OK         6 gate trusts exactly this watch             0x5374c4dF49A5DfF4469e962Cd3b28867C5e528a2
OK           watch points at this gate                  0x116FaaCe9518EA4e42Fa6fEd50FC238A1a129B07

ORIGIN: REAL ORIGIN (SAGA_ORIGIN recorded in origins/deployments/live.env)
RESULT: every hop verified from chain state.
```

## Pre-audit outputs

The same tool's output for the pre-audit runs, on GitHub:

- [`docs/evidence/failure-event-1.txt`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/evidence/failure-event-1.txt)
- [`docs/evidence/failure-event-3.txt`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/evidence/failure-event-3.txt)
- [`docs/evidence/run-1-settlement.txt`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/evidence/run-1-settlement.txt)
- [`docs/evidence/run-2-saga.txt`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/evidence/run-2-saga.txt)
