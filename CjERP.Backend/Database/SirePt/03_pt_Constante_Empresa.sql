/* 02_pt_Constante_Empresa.sql (T&S): nombre de la empresa para SIRE (Campo = EMPRESA_cj, Adicional = RUC, ValorIni = nombre). Idempotente. */
IF NOT EXISTS (SELECT 1 FROM dbo.pt_Constante WHERE Campo = 'EMPRESA_cj' AND Adicional = N'20608627406')
    INSERT dbo.pt_Constante (Campo, Correlativo, ValorIni, Adicional)
    VALUES ('EMPRESA_cj', ISNULL((SELECT MAX(Correlativo) FROM dbo.pt_Constante WHERE Campo = 'EMPRESA_cj'), 0) + 1, N'T&S CORPORATION', N'20608627406');
GO
