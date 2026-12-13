# Schemadateien (XSD)

Unverändert übernommen aus der KoSIT Validator-Konfiguration XRechnung, Release v2026-08-31
(`resources/ubl/2.1/xsd/` und `resources/cii/16b/xsd/`, siehe [`../docs/quellen.md`](../docs/quellen.md)),
und – für die Factur-X-Profile – aus dem FeRD-Paket ZUGFeRD 2.5.2 / Factur-X 1.09.2.
Die Dateien dürfen nicht verändert werden.

| Ordner | Inhalt | Rechteinhaber und Bedingungen |
| --- | --- | --- |
| `ubl-2.1/maindoc/` | `UBL-Invoice-2.1.xsd`, `UBL-CreditNote-2.1.xsd` | OASIS UBL 2.1 OS (04.11.2013), „Copyright (c) OASIS Open 2013. All Rights Reserved.“ – OASIS IPR Policy, Weitergabe mit Copyright-Hinweis |
| `ubl-2.1/common/` | gemeinsame UBL-Module, eingebunden per `xsd:import` | wie oben; `UBL-xmldsig-core-schema-2.1.xsd` ist eine Kopie des W3C-Schemas (W3C Software License), `UBL-XAdES*` nach ETSI |
| `cii-d16b/` | UN/CEFACT Cross Industry Invoice D16B (4 Dateien) | „Copyright (C) UN/CEFACT (2016)“ – darf unverändert kopiert und weitergegeben werden (Hinweis im Kopf jeder Datei) |
| `factur-x-1.09.2-extended/` | Factur-X 1.09.2 / ZUGFeRD 2.5.2, Profil EXTENDED (4 Dateien, Ordner `4_Factur-X_1.09.2_EXTENDED/` des FeRD-Pakets) – nur für BT-24 `urn:cen.eu:en16931:2017#conformant#urn:factur-x.eu:1p0:extended` | FeRD: „Für die Nutzung der Technischen Artefakte (Schemata und Schematron) des ZUGFeRD-Standards gelten die Apache 2.0 Lizenzbedingungen“ – Lizenztext in `LICENSE-Apache-2.0.txt`; Herkunft und Prüfsummen in `docs/quellen.md` |
| `factur-x-1.09.2-minimum/`, `-basicwl/`, `-basic/`, `-en16931/` | Factur-X 1.09.2 / ZUGFeRD 2.5.2, Profile MINIMUM, BASIC WL, BASIC, EN16931 (je 4 Dateien, Ordner `0_` bis `3_Factur-X_1.09.2_…/` des FeRD-Pakets) – nur für CII mit der Kennung des Profils (EN16931: `urn:cen.eu:en16931:2017`; UBL behält UBL 2.1), F28 | wie EXTENDED: Apache-2.0, Lizenztext in jedem Ordner; Prüfsummen in `docs/quellen.md` |

Seit 13.12.2026 liegen die fünf Profile zusätzlich in Factur-X 1.10.0 / ZUGFeRD 2.6 bei
(`factur-x-1.10.0-…/`, je 4 Dateien, Apache-2.0); sie gelten für den „Stand 04.01.2027“
(`src/logic/stand.ts`).

Die App liest die Dateien aus dem Speicher (`src/io/schemas.ts`); sie lädt nichts nach.
