000100******************************************************************
000200* COPYBOOK: SUSEPTAB - PARAMETROS FISCAIS E AREA DE SUBPROGRAMA  *
000300******************************************************************
000400 01  WS-AREA-CALC-TAXA.
000500     05 WS-TX-OPERACAO            PIC X(04).
000600     05 WS-TX-RAMO-IN             PIC X(02).
000700     05 WS-TX-ISENTO-IN           PIC X(01).
000800     05 WS-TX-BASE-IN             PIC 9(11)V99.
000900     05 WS-TX-ALIQ-APLICADA       PIC 9(01)V9999.
001000     05 WS-TX-IOF-OUT             PIC 9(09)V99.
001100     05 WS-TX-STAT-OUT            PIC X(02).
