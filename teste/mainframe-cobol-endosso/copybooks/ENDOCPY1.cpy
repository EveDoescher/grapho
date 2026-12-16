000100******************************************************************
000200* COPYBOOK: ENDOCPY1 - COMMAREA PADRAO ENDOSSO CICS (1024 BYTES) *
000300* ESPELHADO COM JAVA BookEntradaCalculoEndosso / BookRetorno     *
000400******************************************************************
000500 01  LK-ENDOSSO-COMMAREA.
000600     05 LK-HEADER-ENTRADA.
000700        10 LK-CD-TRANSACAO        PIC X(08).
000800        10 LK-NR-APOLICE          PIC X(20).
000900        10 LK-CPF-CNPJ            PIC X(14).
001000        10 LK-NM-SEGURADO         PIC X(30).
001100        10 LK-CD-RAMO             PIC X(02).
001200        10 LK-TP-ENDOSSO          PIC X(15).
001300        10 LK-CD-CHASSI           PIC X(17).
001400        10 LK-VL-IS-NOVA          PIC 9(13)V99.
001500        10 LK-QTD-DIAS-REST       PIC 9(04).
001600        10 LK-FLG-ISENTO-IOF      PIC X(01).
001700     05 LK-BLOCO-RETORNO.
001800        10 LK-CD-RETORNO          PIC X(02).
001900           88 RET-CICS-SUCESSO             VALUE '00'.
002000           88 RET-CICS-ALERTA-TARIFA       VALUE '04'.
002100           88 RET-CICS-BLOQ-SINISTRO       VALUE '12'.
002200           88 RET-CICS-ABEND-DB2           VALUE '88'.
002300        10 LK-NR-PROTOCOLO        PIC X(16).
002400        10 LK-VL-PREMIO-LIQ       PIC 9(11)V99.
002500        10 LK-VL-IOF-APURADO      PIC 9(09)V99.
002600        10 LK-MSG-RETORNO         PIC X(80).
