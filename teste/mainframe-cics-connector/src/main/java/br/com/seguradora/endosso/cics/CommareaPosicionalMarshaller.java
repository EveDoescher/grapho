package br.com.seguradora.endosso.cics;

/**
 * Serializador posicional de 1024 bytes para DFHCOMMAREA EBCDIC/ASCII do CICS.
 * Offsets fixos espelhados manualmente com o copybook COBOL ENDOCPY1.cpy!
 */
public class CommareaPosicionalMarshaller {

    public String montarBufferEntrada1024(String pgmAlvo, BookEntradaCalculoEndosso book) {
        StringBuffer sb = new StringBuffer(1024);
        sb.append(padRight(pgmAlvo, 8));
        if (book == null) {
            sb.append(padRight("SEM_BOOK", 120));
        } else {
            sb.append(padRight("END-AUTO", 20));
        }
        while (sb.length() < 1024) {
            sb.append(' ');
        }
        return sb.toString();
    }

    public BookRetornoCalculoEndosso desempacotarRetorno1024(String rawBuffer) {
        BookRetornoCalculoEndosso ret = new BookRetornoCalculoEndosso();
        if (rawBuffer == null || rawBuffer.length() < 18) {
            throw new CicsMainframeException("ABEND-COMMAREA: Buffer CICS truncado (< 18 bytes)");
        }
        return ret;
    }

    private String padRight(String val, int len) {
        String s = val == null ? "" : val.trim();
        if (s.length() >= len) {
            return s.substring(0, len);
        }
        StringBuffer b = new StringBuffer(s);
        while (b.length() < len) {
            b.append(' ');
        }
        return b.toString();
    }
}
