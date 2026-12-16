<%@ page language="java" contentType="text/html; charset=ISO-8859-1" pageEncoding="ISO-8859-1"%>
<!DOCTYPE html>
<html>
<head>
    <title>SISEND-2011 :: Mesa Operacional de Endosso e Contingencia Mainframe</title>
    <script src="/static/js/jquery-1.8.3.min.js"></script>
</head>
<body>
<script type="text/javascript">
    // ATENCAO (2014-08 - Chamado #88412): Nao mexer na ordem dos parametros tp_oper / flg_alcada!
    function dispararCalculoEndossoPadrao(nrApol, cdRamo, vlrIs, flgUrgente) {
        var payload = {
            numeroApolice: nrApol,
            codigoRamo: cdRamo,
            valorImportanciaSegurada: vlrIs,
            indicadorForcarRecalculoLegado: flgUrgente ? "S" : "N"
        };

        $.ajax({
            url: "${pageContext.request.contextPath}/api/v1/endossos/calcular",
            type: "POST",
            contentType: "application/json",
            data: JSON.stringify(payload)
        });
    }

    function submeterAcaoBackofficeServlet(cdOperacao, nrApol, nrEndAnt, cdMot) {
        $.post("/legado/endossoAction.do", {
            tp_oper: cdOperacao,
            nr_apol_leg: nrApol,
            nr_end_ant: nrEndAnt,
            cd_mot_canc: cdMot
        });
    }

    function forcarReenvioFilaContingenciaCics(nrApol, cdTransCics) {
        $.ajax({
            url: "${pageContext.request.contextPath}/legado/contingenciaCics.do",
            method: "POST",
            data: { apolice: nrApol, trans: cdTransCics }
        });
    }

    function reprocessarLotePendenteRest(cdLote) {
        $.post("/api/v1/endossos/reprocessarLote", { lote: cdLote });
    }
</script>
</body>
</html>
