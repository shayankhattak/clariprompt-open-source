import type { Messages } from './en';

const keys = ['hint', 'placeholder', 'privacyHint', 'cost', 'doneHint', 'empty', 'saved', 'saving', 'unsaved', 'questionCount', 'reviewHint', 'memoryHint', 'sources', 'sourceBacked', 'sourceText', 'removeConfirm', 'forgetConfirm', 'included', 'chooseSaved', 'chooseWork', 'addSelected', 'restore', 'restoreHint', 'exclusions', 'importExclusions', 'exclusionsHint', 'voice', 'voiceHint', 'voiceStop', 'voiceTranscript', 'voiceUse', 'storageProtected', 'storageBestEffort', 'localOnly', 'noContext', 'versions', 'learning', 'sample', 'sessionOnlyHint', 'reintroduce', 'reintroduceConfirm', 'showMore', 'recoverDraft', 'excluded', 'downloadOriginal', 'manageSource'] as const;

// One line per key. Copy is localized; native-speaker review remains part of release acceptance.
const text: Record<string, string> = {
de: `Kurze Notizen, Tippfehler und unvollständige Sätze sind in Ordnung. Ergänze nur Nützliches für dieses Gespräch.
Zum Beispiel: Shopify-Entwickler, 3 Jahre. GreenLeaf braucht 3 Seiten. Lena genehmigt den Umfang. Preis noch offen…
Lokale Quellen werden vor der KI-Verarbeitung ausgeschlossen. Gesprächsaudio wird separat verarbeitet; dieselbe Information kann beim Aussprechen in einem cloudtranskribierten Gespräch trotzdem übertragen werden.
Speichern ist lokal und kostenlos. Ordnen nutzt KI-Guthaben, bei großen Profilen bis zu 2 Durchläufe. Es startet nur auf deine Wahl. Auch eine verlorene Antwort kann Guthaben verbraucht haben.
Du kannst die gespeicherten Informationen nutzen. Optionale Details können warten.
Entwurf gespeichert. Ergänze hilfreiche Informationen, wenn du bereit bist.
Auf diesem Gerät gespeichert
Wird gespeichert…
Noch nicht gespeichert
Frage {count} von 3. Du kannst jederzeit abschließen.
KI-geordneter Text ist ein Entwurf. Prüfe Namen, Preise, Daten, Zuständigkeit und Unsicherheiten, bevor du Aussagen aus Dokumenten nutzt.
Diese Quellen bauen deinen lokalen Profilkontext auf. Quellenbasierte Angaben sind nicht einzeln bestätigt. Nur relevante erlaubte Informationen werden mit KI-Anfragen gesendet.
Quellen und Originale
Quellenbasiert
Quelltext
Diese Quelle und ihre gespeicherten Versionen aus diesem Profil löschen? Unabhängig gespeicherte Angaben und alte Exporte bleiben. Diese Quelle wird nicht mehr für neuen Kontext verwendet.
Diese Quelle und abgeleitete Fakten künftig ausschließen? Das Original bleibt bis zur Entfernung auf diesem Gerät. Alte Exporte und frühere Gesprächsaufzeichnungen sind getrennt.
{count} Quellen passen in den aktuellen Kontext.
Gespeicherten Eintrag wählen…
Importierte Arbeitsquelle wählen…
Ausgewählte Quelle hinzufügen
Wiederhergestellte Informationen prüfen
Wiederhergestellte Informationen sind inaktiv. Dieser Stand kann später entfernte Angaben enthalten. Importiere zuerst neuere Ausschlüsse oder aktiviere diesen früheren Stand bewusst.
Gedächtnisausschlüsse exportieren
Gedächtnisausschlüsse importieren
Halte diese private Datei aktuell. Sie hilft nach einem Gerätereset, neuere Vergessensentscheidungen auf eine ältere Sicherung anzuwenden.
Grobe Notizen diktieren
Sprache nutzt Transkriptionsguthaben. Prüfe den Text vor dem Hinzufügen. Die Aufnahme startet kein Sprachstil-Interview.
Aufnahme stoppen
Transkript prüfen
Dieses Transkript verwenden
Browserspeicherung ist dauerhaft angefragt und aktiviert. Das Löschen von Websitedaten kann lokale Erinnerungen trotzdem entfernen. Bewahre eine Sicherung auf.
Dauerhafte Browserspeicherung ist nicht garantiert. Gelöschte Websitedaten oder Speicherknappheit können lokale Erinnerungen entfernen. Bewahre eine Sicherung auf.
Nur lokal
Noch kein nutzbarer Text. Ergänze eine Notiz oder prüfe extrahierten Dokumenttext.
Frühere Quellversionen
Dauerhafte Fakten aus Gesprächen zur Prüfung vorschlagen
Beispiel ausprobieren
Audio und ausgewählter Kontext werden weiterhin in der Cloud verarbeitet; es gilt die normale Aufbewahrung des Anbieters. Diese App speichert weder Transkript noch Zusammenfassungen oder Lernaktualisierungen dieses Gesprächs. Bereits gespeicherte Profildaten bleiben unverändert.
Diese Quelle wieder verwenden
Diese Quelle bewusst wieder zulassen? Das kann zuvor ausgeschlossene Informationen zurückbringen. Beschränkungen auf lokale Verarbeitung gelten weiterhin.
3 weitere Quellen anzeigen
Frühere geführte Antworten wiederherstellen
Wird nicht in Gesprächen verwendet
Original herunterladen
Diese Quelle verwalten`,
fr: `Les notes courtes, fautes et phrases inachevées conviennent. Ajoutez seulement ce qui est utile à cette conversation.
Par exemple : développeur Shopify, 3 ans. GreenLeaf veut 3 pages. Lena valide le périmètre. Prix non confirmé…
Les sources locales sont exclues avant le traitement par IA. L’audio est traité séparément : dire la même information pendant un appel transcrit dans le cloud peut quand même l’envoyer.
L’enregistrement est local et gratuit. L’organisation utilise vos crédits IA, jusqu’à 2 lots pour un grand profil. Elle démarre uniquement à votre demande. Une réponse perdue peut avoir consommé des crédits.
Vous pouvez utiliser les informations enregistrées. Les détails facultatifs peuvent attendre.
Brouillon enregistré. Ajoutez des informations utiles quand vous le souhaitez.
Enregistré sur cet appareil
Enregistrement…
Pas encore enregistré
Question {count} sur 3. Vous pouvez terminer à tout moment.
Le texte organisé par IA est un brouillon. Vérifiez les noms, prix, dates, responsabilités et incertitudes avant d’utiliser des affirmations tirées des documents.
Ces sources enrichissent le contexte local du profil. Les informations issues des sources ne sont pas confirmées individuellement. Seules les informations pertinentes et autorisées sont envoyées à l’IA.
Sources et originaux
Issu d’une source
Texte de la source
Supprimer cette source et ses versions de ce profil ? Les informations enregistrées indépendamment et les anciens exports restent. Cette source ne sera plus utilisée pour le nouveau contexte.
Exclure cette source et ses faits dérivés du futur contexte ? L’original reste sur cet appareil jusqu’à son retrait. Les anciens exports et appels sont distincts.
{count} sources tiennent dans le contexte actuel.
Choisir un élément enregistré…
Choisir une source de travail importée…
Ajouter la source sélectionnée
Vérifier les informations récupérées
Les informations récupérées sont inactives. Cet instantané peut contenir des données supprimées ensuite. Importez d’abord des exclusions plus récentes ou activez volontairement cet ancien état.
Exporter les exclusions de mémoire
Importer les exclusions de mémoire
Gardez ce fichier privé à jour. Il aide à appliquer les choix d’oubli récents à une ancienne sauvegarde après réinitialisation de l’appareil.
Dicter des notes
La voix utilise des crédits de transcription. Vérifiez le texte avant de l’ajouter. L’enregistrement ne lance pas d’entretien de style vocal.
Arrêter l’enregistrement
Vérifier la transcription
Utiliser cette transcription
La persistance du navigateur est activée. Effacer les données du site peut néanmoins supprimer la mémoire locale. Gardez une sauvegarde.
La persistance du navigateur n’est pas garantie. L’effacement des données ou le manque d’espace peut supprimer la mémoire locale. Gardez une sauvegarde.
Local uniquement
Pas encore de texte utilisable. Ajoutez une note ou vérifiez le texte extrait d’un document.
Versions précédentes de la source
Proposer des faits durables issus des appels pour vérification
Essayer un exemple
L’audio et le contexte sélectionné utilisent toujours le cloud et la conservation habituelle du fournisseur. Cette app n’enregistre ni transcription, ni résumé, ni mise à jour de mémoire pour cet appel. La mémoire de profil déjà enregistrée reste inchangée.
Utiliser à nouveau cette source
Autoriser volontairement cette source à nouveau ? Cela peut réintroduire des informations exclues. Les restrictions de traitement local restent applicables.
Afficher 3 sources de plus
Récupérer les réponses guidées précédentes
Non utilisé dans les appels
Télécharger l’original
Gérer cette source`,
es: `Puedes escribir notas breves, con errores o frases incompletas. Añade solo información útil para esta conversación.
Por ejemplo: desarrollador Shopify, 3 años. GreenLeaf necesita 3 páginas. Lena aprueba el alcance. Precio sin confirmar…
Las fuentes locales se excluyen antes del procesamiento con IA. El audio se procesa por separado: decir la misma información en una llamada transcrita en la nube puede enviarla igualmente.
Guardar es local y gratuito. Organizar usa créditos de IA, hasta 2 lotes para perfiles grandes. Solo empieza cuando lo eliges. Una respuesta perdida puede haber consumido créditos.
Puedes usar la información guardada. Los detalles opcionales pueden esperar.
Borrador guardado. Añade información útil cuando quieras.
Guardado en este dispositivo
Guardando…
Todavía sin guardar
Pregunta {count} de 3. Puedes terminar cuando quieras.
El texto organizado por IA es un borrador. Revisa nombres, precios, fechas, responsabilidades e incertidumbres antes de usar afirmaciones de documentos.
Estas fuentes crean el contexto local de tu perfil. La información de las fuentes no se confirma individualmente. Solo se envía a la IA información pertinente y permitida.
Fuentes y originales
Basado en una fuente
Texto de la fuente
¿Eliminar esta fuente y sus versiones de este perfil? La información guardada por separado y las exportaciones anteriores permanecen. Esta fuente ya no se usará en el nuevo contexto.
¿Excluir esta fuente y sus hechos derivados del contexto futuro? El original permanece en el dispositivo hasta eliminarlo. Las exportaciones y llamadas anteriores son independientes.
{count} fuentes caben en el contexto actual.
Elegir un elemento guardado…
Elegir una fuente de trabajo importada…
Añadir fuente seleccionada
Revisar información recuperada
La información recuperada está inactiva. Esta copia puede contener datos eliminados después. Importa primero exclusiones más recientes o activa deliberadamente este estado anterior.
Exportar exclusiones de memoria
Importar exclusiones de memoria
Mantén actualizado este archivo privado. Permite aplicar decisiones de olvido recientes al restaurar una copia antigua tras reiniciar el dispositivo.
Dictar notas
La voz usa créditos de transcripción. Revisa el texto antes de añadirlo. La grabación no inicia una entrevista de estilo de voz.
Detener grabación
Revisar transcripción
Usar esta transcripción
La persistencia del navegador está activada. Borrar los datos del sitio aún puede eliminar la memoria local. Guarda una copia de seguridad.
La persistencia del navegador no está garantizada. Borrar datos o la falta de espacio puede eliminar la memoria local. Guarda una copia de seguridad.
Solo local
Aún no hay texto utilizable. Añade una nota o revisa el texto extraído de un documento.
Versiones anteriores de la fuente
Sugerir hechos duraderos de llamadas para revisarlos
Probar un ejemplo
El audio y el contexto seleccionado siguen usando la nube y la retención habitual del proveedor. Esta app no guarda la transcripción, los resúmenes ni actualizaciones de memoria de esta llamada. La memoria del perfil ya guardada no cambia.
Volver a usar esta fuente
¿Permitir deliberadamente esta fuente otra vez? Puede reintroducir información excluida. Se mantienen las restricciones de procesamiento local.
Mostrar 3 fuentes más
Recuperar respuestas guiadas anteriores
No se usa en llamadas
Descargar original
Gestionar esta fuente`,
it: `Vanno bene note brevi, errori e frasi incomplete. Aggiungi solo informazioni utili per questa conversazione.
Ad esempio: sviluppatore Shopify, 3 anni. GreenLeaf richiede 3 pagine. Lena approva l’ambito. Prezzo non confermato…
Le fonti locali sono escluse prima dell’elaborazione IA. L’audio viene elaborato separatamente: pronunciare gli stessi dati in una chiamata trascritta nel cloud può comunque inviarli.
Il salvataggio è locale e gratuito. L’organizzazione usa crediti IA, fino a 2 lotti per profili grandi. Parte solo quando lo scegli. Una risposta persa può aver consumato crediti.
Puoi usare le informazioni salvate. I dettagli facoltativi possono aspettare.
Bozza salvata. Aggiungi informazioni utili quando vuoi.
Salvato su questo dispositivo
Salvataggio…
Non ancora salvato
Domanda {count} di 3. Puoi terminare in qualsiasi momento.
Il testo organizzato dall’IA è una bozza. Controlla nomi, prezzi, date, responsabilità e incertezze prima di usare affermazioni ricavate dai documenti.
Queste fonti creano il contesto locale del profilo. Le informazioni tratte dalle fonti non sono confermate singolarmente. All’IA vengono inviate solo informazioni pertinenti e consentite.
Fonti e originali
Basato su una fonte
Testo della fonte
Eliminare questa fonte e le sue versioni dal profilo? Le informazioni salvate separatamente e le vecchie esportazioni restano. La fonte non verrà più usata nel nuovo contesto.
Escludere la fonte e i fatti derivati dal contesto futuro? L’originale resta sul dispositivo fino alla rimozione. Vecchie esportazioni e chiamate precedenti sono separate.
Nel contesto attuale entrano {count} fonti.
Scegli un elemento salvato…
Scegli una fonte di lavoro importata…
Aggiungi la fonte selezionata
Controlla le informazioni recuperate
Le informazioni recuperate sono inattive. Questa copia può contenere dati eliminati in seguito. Importa prima esclusioni più recenti o attiva consapevolmente questo stato precedente.
Esporta esclusioni della memoria
Importa esclusioni della memoria
Tieni aggiornato questo file privato. Aiuta ad applicare le scelte di oblio più recenti quando ripristini un vecchio backup dopo un reset.
Detta appunti
La voce usa crediti di trascrizione. Controlla il testo prima di aggiungerlo. La registrazione non avvia un’intervista sullo stile vocale.
Interrompi registrazione
Controlla trascrizione
Usa questa trascrizione
La persistenza del browser è attiva. Eliminare i dati del sito può comunque rimuovere la memoria locale. Conserva un backup.
La persistenza del browser non è garantita. La cancellazione dei dati o lo spazio insufficiente possono rimuovere la memoria locale. Conserva un backup.
Solo locale
Ancora nessun testo utilizzabile. Aggiungi una nota o controlla il testo estratto da un documento.
Versioni precedenti della fonte
Suggerisci fatti duraturi dalle chiamate per la mia revisione
Prova un esempio
Audio e contesto selezionato usano ancora il cloud e la normale conservazione del fornitore. L’app non salva trascrizioni, riepiloghi o aggiornamenti di memoria per questa chiamata. La memoria del profilo già salvata resta invariata.
Usa di nuovo questa fonte
Consentire di nuovo questa fonte consapevolmente? Può reintrodurre informazioni escluse. Restano valide le limitazioni di elaborazione locale.
Mostra altre 3 fonti
Recupera le risposte guidate precedenti
Non usato nelle chiamate
Scarica originale
Gestisci questa fonte`,
nl: `Korte notities, typefouten en onvolledige zinnen zijn prima. Voeg alleen toe wat nuttig is voor dit gesprek.
Bijvoorbeeld: Shopify-ontwikkelaar, 3 jaar. GreenLeaf wil 3 pagina’s. Lena keurt de scope goed. Prijs nog niet bevestigd…
Lokale bronnen worden vóór AI-verwerking uitgesloten. Gespreksaudio wordt apart verwerkt: dezelfde informatie uitspreken in een cloudgetranscribeerd gesprek kan die alsnog versturen.
Opslaan is lokaal en gratis. Ordenen gebruikt AI-tegoed, maximaal 2 batches voor grote profielen. Het start alleen wanneer jij dat kiest. Ook een verloren antwoord kan tegoed hebben gebruikt.
Je kunt de opgeslagen informatie gebruiken. Optionele details kunnen wachten.
Concept opgeslagen. Voeg nuttige informatie toe wanneer je wilt.
Op dit apparaat opgeslagen
Opslaan…
Nog niet opgeslagen
Vraag {count} van 3. Je kunt op elk moment afronden.
Door AI geordende tekst is een concept. Controleer namen, prijzen, datums, verantwoordelijkheden en onzekerheden voordat je documentclaims gebruikt.
Deze bronnen vormen je lokale profielcontext. Broninformatie is niet afzonderlijk bevestigd. Alleen relevante toegestane informatie wordt met AI-verzoeken verstuurd.
Bronnen en originelen
Op een bron gebaseerd
Brontekst
Deze bron en opgeslagen versies uit dit profiel verwijderen? Onafhankelijk opgeslagen informatie en oude exports blijven bestaan. Deze bron wordt niet meer voor nieuwe context gebruikt.
Deze bron en afgeleide feiten uitsluiten van toekomstige context? Het origineel blijft op dit apparaat tot verwijdering. Oude exports en eerdere gesprekken staan daar los van.
{count} bronnen passen in de huidige context.
Een opgeslagen item kiezen…
Een geïmporteerde werkbron kiezen…
Geselecteerde bron toevoegen
Herstelde informatie controleren
Herstelde informatie is inactief. Deze momentopname kan later verwijderde gegevens bevatten. Importeer eerst nieuwere uitsluitingen of activeer deze historische gegevens bewust.
Geheugenuitsluitingen exporteren
Geheugenuitsluitingen importeren
Houd dit privébestand actueel. Het helpt nieuwere vergeetkeuzes toe te passen op een oude back-up na een apparaatreset.
Ruwe notities dicteren
Spraak gebruikt transcriptietegoed. Controleer de tekst voordat je die toevoegt. Opnemen start geen spreekstijlinterview.
Opname stoppen
Transcript controleren
Dit transcript gebruiken
Browserpersistentie is ingeschakeld. Sitegegevens wissen kan lokaal geheugen alsnog verwijderen. Bewaar een back-up.
Browserpersistentie is niet gegarandeerd. Gegevens wissen of opslagtekort kan lokaal geheugen verwijderen. Bewaar een back-up.
Alleen lokaal
Nog geen bruikbare tekst. Voeg een notitie toe of controleer geëxtraheerde documenttekst.
Eerdere bronversies
Blijvende feiten uit gesprekken ter beoordeling voorstellen
Een voorbeeld proberen
Audio en geselecteerde context gebruiken nog steeds de cloud en de gebruikelijke bewaartermijnen van de aanbieder. Deze app slaat geen transcript, samenvattingen of geheugenupdates van dit gesprek op. Eerder opgeslagen profielgeheugen blijft ongewijzigd.
Deze bron opnieuw gebruiken
Deze bron bewust opnieuw toestaan? Dit kan uitgesloten informatie terugbrengen. Beperkingen op lokale verwerking blijven gelden.
Nog 3 bronnen tonen
Eerdere begeleide antwoorden herstellen
Niet gebruikt in gesprekken
Origineel downloaden
Deze bron beheren`,
sv: `Korta anteckningar, stavfel och ofullständiga meningar går bra. Lägg bara till sådant som hjälper i samtalet.
Till exempel: Shopify-utvecklare, 3 år. GreenLeaf behöver 3 sidor. Lena godkänner omfattningen. Priset är inte bekräftat…
Lokala källor utesluts före AI-bearbetning. Samtalsljud behandlas separat: samma information kan ändå skickas om den sägs i ett molntranskriberat samtal.
Att spara är lokalt och gratis. AI-ordning använder krediter, upp till 2 omgångar för stora profiler. Det startar bara när du väljer det. Även ett förlorat svar kan ha använt krediter.
Du kan använda sparad information. Valfria detaljer kan vänta.
Utkast sparat. Lägg till användbar information när du vill.
Sparat på den här enheten
Sparar…
Inte sparat ännu
Fråga {count} av 3. Du kan avsluta när som helst.
AI-ordnad text är ett utkast. Kontrollera namn, priser, datum, ansvar och osäkerheter innan du använder uppgifter från dokument.
Källorna bygger din lokala profilkontext. Källuppgifter är inte individuellt bekräftade. Endast relevant tillåten information skickas med AI-förfrågningar.
Källor och original
Källbaserat
Källtext
Ta bort källan och dess sparade versioner från profilen? Självständigt sparade uppgifter och gamla exporter finns kvar. Källan används inte längre i ny kontext.
Uteslut källan och dess härledda fakta från framtida kontext? Originalet finns på enheten tills det tas bort. Gamla exporter och tidigare samtal är separata.
{count} källor ryms i aktuell kontext.
Välj en sparad post…
Välj en importerad arbetskälla…
Lägg till vald källa
Granska återställd information
Återställd information är inaktiv. Kopian kan innehålla sådant du tog bort senare. Importera först nyare undantag eller aktivera det historiska innehållet medvetet.
Exportera minnesundantag
Importera minnesundantag
Håll den privata filen aktuell. Den hjälper dig tillämpa senare glömval när du återställer en äldre säkerhetskopia efter en enhetsåterställning.
Diktera anteckningar
Röst använder transkriptionskrediter. Granska texten innan den läggs till. Inspelning startar ingen intervju om talstil.
Stoppa inspelningen
Granska transkriptet
Använd transkriptet
Beständig webbläsarlagring är aktiverad. Raderade webbplatsdata kan ändå ta bort lokalt minne. Behåll en säkerhetskopia.
Beständig webbläsarlagring garanteras inte. Raderade data eller lagringsbrist kan ta bort lokalt minne. Behåll en säkerhetskopia.
Endast lokalt
Ingen användbar text ännu. Lägg till en anteckning eller granska extraherad dokumenttext.
Tidigare källversioner
Föreslå varaktiga fakta från samtal för granskning
Prova ett exempel
Ljud och vald kontext använder fortfarande molnet och leverantörens normala lagringstid. Appen sparar inte transkript, sammanfattningar eller minnesuppdateringar från samtalet. Redan sparat profilminne ändras inte.
Använd källan igen
Tillåta källan medvetet igen? Det kan återinföra tidigare utesluten information. Begränsningar till lokal bearbetning gäller fortfarande.
Visa 3 källor till
Återställ tidigare guidade svar
Används inte i samtal
Ladda ner original
Hantera källan`,
da: `Korte noter, stavefejl og ufuldstændige sætninger er fine. Tilføj kun det, der er nyttigt for samtalen.
For eksempel: Shopify-udvikler, 3 år. GreenLeaf skal bruge 3 sider. Lena godkender omfanget. Pris ikke bekræftet…
Lokale kilder udelades før AI-behandling. Samtalelyd behandles separat: de samme oplysninger kan stadig sendes, hvis du siger dem i et cloudtransskriberet opkald.
Det er gratis at gemme lokalt. Organisering bruger AI-kreditter, op til 2 portioner for store profiler. Det starter kun, når du vælger det. Et mistet svar kan stadig have brugt kreditter.
Du kan bruge de gemte oplysninger. Valgfrie detaljer kan vente.
Kladde gemt. Tilføj nyttige oplysninger, når du er klar.
Gemt på denne enhed
Gemmer…
Ikke gemt endnu
Spørgsmål {count} af 3. Du kan afslutte når som helst.
AI-organiseret tekst er en kladde. Kontrollér navne, priser, datoer, ansvar og usikkerhed, før du bruger oplysninger fra dokumenter.
Kilderne opbygger din lokale profilkontekst. Kildeoplysninger er ikke bekræftet enkeltvis. Kun relevante, tilladte oplysninger sendes med AI-anmodninger.
Kilder og originaler
Kildebaseret
Kildetekst
Slet kilden og dens gemte versioner fra profilen? Uafhængigt gemte oplysninger og gamle eksporter bliver. Kilden bruges ikke længere i ny kontekst.
Udelad kilden og dens afledte fakta fra fremtidig kontekst? Originalen bliver på enheden, indtil den fjernes. Gamle eksporter og tidligere opkald er adskilte.
{count} kilder passer i den aktuelle kontekst.
Vælg et gemt element…
Vælg en importeret arbejdskilde…
Tilføj den valgte kilde
Gennemgå gendannede oplysninger
Gendannede oplysninger er inaktive. Kopien kan indeholde oplysninger, du senere fjernede. Importér først nyere udeladelser, eller aktivér bevidst den historiske kopi.
Eksportér hukommelsesudeladelser
Importér hukommelsesudeladelser
Hold denne private fil opdateret. Den hjælper med at anvende nyere valg om at glemme ved gendannelse af en gammel sikkerhedskopi efter nulstilling af enheden.
Diktér noter
Stemme bruger transskriptionskreditter. Gennemgå teksten, før du tilføjer den. Optagelsen starter ikke et interview om talestil.
Stop optagelse
Gennemgå transskription
Brug denne transskription
Vedvarende browserlagring er aktiveret. Sletning af webstedsdata kan stadig fjerne lokal hukommelse. Behold en sikkerhedskopi.
Vedvarende browserlagring er ikke garanteret. Slettede data eller pladsmangel kan fjerne lokal hukommelse. Behold en sikkerhedskopi.
Kun lokalt
Ingen brugbar tekst endnu. Tilføj en note, eller gennemgå tekst udtrukket fra et dokument.
Tidligere kildeversioner
Foreslå varige fakta fra opkald til min gennemgang
Prøv et eksempel
Lyd og valgt kontekst bruger stadig cloudbehandling og udbyderens normale opbevaring. Appen gemmer ikke opkaldets transskription, resuméer eller hukommelsesopdateringer. Tidligere gemt profilviden forbliver uændret.
Brug denne kilde igen
Vil du bevidst tillade kilden igen? Det kan genindføre oplysninger, du tidligere udelod. Begrænsninger til lokal behandling gælder stadig.
Vis 3 kilder mere
Gendan tidligere guidede svar
Bruges ikke i opkald
Download original
Administrér denne kilde`,
nb: `Korte notater, skrivefeil og ufullstendige setninger er greit. Legg bare til det som er nyttig for samtalen.
For eksempel: Shopify-utvikler, 3 år. GreenLeaf trenger 3 sider. Lena godkjenner omfanget. Pris ikke bekreftet…
Lokale kilder utelates før KI-behandling. Samtalelyd behandles separat: de samme opplysningene kan likevel sendes hvis de sies i en skytranskribert samtale.
Det er gratis å lagre lokalt. Organisering bruker KI-kreditter, opptil 2 omganger for store profiler. Det starter bare når du velger det. Et tapt svar kan likevel ha brukt kreditter.
Du kan bruke de lagrede opplysningene. Valgfrie detaljer kan vente.
Utkast lagret. Legg til nyttige opplysninger når du er klar.
Lagret på denne enheten
Lagrer…
Ikke lagret ennå
Spørsmål {count} av 3. Du kan avslutte når som helst.
KI-organisert tekst er et utkast. Kontroller navn, priser, datoer, ansvar og usikkerhet før du bruker opplysninger fra dokumenter.
Kildene bygger din lokale profilkontekst. Kildeopplysninger er ikke bekreftet enkeltvis. Bare relevante, tillatte opplysninger sendes med KI-forespørsler.
Kilder og originaler
Kildebasert
Kildetekst
Slette kilden og de lagrede versjonene fra profilen? Uavhengig lagrede opplysninger og gamle eksporter blir værende. Kilden brukes ikke lenger i ny kontekst.
Utelate kilden og avledede fakta fra fremtidig kontekst? Originalen blir på enheten til den fjernes. Gamle eksporter og tidligere samtaler er separate.
{count} kilder får plass i gjeldende kontekst.
Velg et lagret element…
Velg en importert arbeidskilde…
Legg til valgt kilde
Se gjennom gjenopprettede opplysninger
Gjenopprettede opplysninger er inaktive. Kopien kan inneholde data du fjernet senere. Importer nyere utelatelser først, eller aktiver dette historiske innholdet bevisst.
Eksporter minneutelatelser
Importer minneutelatelser
Hold denne private filen oppdatert. Den hjelper med nyere glemmevalg når en eldre sikkerhetskopi gjenopprettes etter tilbakestilling av enheten.
Dikter notater
Stemme bruker transkripsjonskreditter. Se gjennom teksten før du legger den til. Opptaket starter ikke et intervju om talestil.
Stopp opptak
Se gjennom transkripsjon
Bruk denne transkripsjonen
Varig nettleserlagring er aktivert. Sletting av nettstedsdata kan likevel fjerne lokalt minne. Behold en sikkerhetskopi.
Varig nettleserlagring er ikke garantert. Slettede data eller plassmangel kan fjerne lokalt minne. Behold en sikkerhetskopi.
Bare lokalt
Ingen brukbar tekst ennå. Legg til et notat eller se gjennom tekst hentet fra et dokument.
Tidligere kildeversjoner
Foreslå varige fakta fra samtaler for gjennomgang
Prøv et eksempel
Lyd og valgt kontekst bruker fortsatt skybehandling og leverandørens vanlige lagring. Appen lagrer ikke samtalens transkripsjon, sammendrag eller minneoppdateringer. Eksisterende lagret profilminne endres ikke.
Bruk kilden igjen
Tillate kilden bevisst igjen? Det kan gjeninnføre opplysninger som ble utelatt. Begrensninger til lokal behandling gjelder fortsatt.
Vis 3 kilder til
Gjenopprett tidligere veiledede svar
Brukes ikke i samtaler
Last ned original
Administrer denne kilden`,
fi: `Lyhyet muistiinpanot, kirjoitusvirheet ja keskeneräiset lauseet käyvät. Lisää vain tähän keskusteluun hyödyllisiä tietoja.
Esimerkiksi: Shopify-kehittäjä, 3 vuotta. GreenLeaf tarvitsee 3 sivua. Lena hyväksyy laajuuden. Hintaa ei ole vahvistettu…
Paikalliset lähteet jätetään pois ennen tekoälykäsittelyä. Puheluääni käsitellään erikseen: samojen tietojen sanominen pilvessä litteroitavassa puhelussa voi silti lähettää ne.
Paikallinen tallennus on maksutonta. Järjestäminen käyttää tekoälykrediittejä, suurissa profiileissa enintään 2 erää. Se alkaa vain valitessasi. Kadonnut vastauskin on voinut kuluttaa krediittejä.
Voit käyttää tallennettuja tietoja. Valinnaiset yksityiskohdat voivat odottaa.
Luonnos tallennettu. Lisää hyödyllisiä tietoja, kun olet valmis.
Tallennettu tälle laitteelle
Tallennetaan…
Ei vielä tallennettu
Kysymys {count}/3. Voit lopettaa milloin tahansa.
Tekoälyn järjestämä teksti on luonnos. Tarkista nimet, hinnat, päivämäärät, vastuut ja epävarmuudet ennen asiakirjoista poimittujen väitteiden käyttöä.
Nämä lähteet rakentavat profiilisi paikallista kontekstia. Lähdetietoja ei ole vahvistettu yksitellen. Tekoälypyyntöihin lähetetään vain olennaiset sallitut tiedot.
Lähteet ja alkuperäiset
Lähteeseen perustuva
Lähdeteksti
Poistetaanko tämä lähde ja sen tallennetut versiot profiilista? Erikseen tallennetut tiedot ja vanhat viennit säilyvät. Tätä lähdettä ei enää käytetä uuteen kontekstiin.
Suljetaanko lähde ja siitä johdetut tiedot tulevasta kontekstista? Alkuperäinen jää laitteelle poistamiseen asti. Vanhat viennit ja aiemmat puhelut ovat erillisiä.
Nykyiseen kontekstiin mahtuu {count} lähdettä.
Valitse tallennettu kohde…
Valitse tuotu työlähde…
Lisää valittu lähde
Tarkista palautetut tiedot
Palautetut tiedot eivät ole käytössä. Tämä kopio voi sisältää myöhemmin poistamiasi tietoja. Tuo ensin uudemmat poissulut tai ota historiallinen palautus tietoisesti käyttöön.
Vie muistin poissulut
Tuo muistin poissulut
Pidä tämä yksityinen tiedosto ajan tasalla. Se auttaa soveltamaan myöhempiä unohtamisvalintoja vanhan varmuuskopion palautuksessa laitteen nollauksen jälkeen.
Sanele muistiinpanoja
Puhe käyttää litterointikrediittejä. Tarkista teksti ennen lisäämistä. Tallennus ei käynnistä puhetyylihaastattelua.
Lopeta tallennus
Tarkista litterointi
Käytä tätä litterointia
Selaimen pysyvä tallennus on käytössä. Sivustotietojen tyhjentäminen voi silti poistaa paikallisen muistin. Säilytä varmuuskopio.
Selaimen pysyvää tallennusta ei taata. Tietojen tyhjennys tai tilanpuute voi poistaa paikallisen muistin. Säilytä varmuuskopio.
Vain paikallinen
Ei vielä käyttökelpoista tekstiä. Lisää muistiinpano tai tarkista asiakirjasta poimittu teksti.
Aiemmat lähdeversiot
Ehdota puheluista pysyviä tietoja tarkistettavakseni
Kokeile esimerkkiä
Ääni ja valittu konteksti käyttävät edelleen pilvikäsittelyä ja palveluntarjoajan normaalia säilytysaikaa. Sovellus ei tallenna tämän puhelun litterointia, yhteenvetoja tai muistin päivityksiä. Aiemmin tallennettu profiilimuisti säilyy ennallaan.
Käytä lähdettä uudelleen
Sallitaanko tämä lähde tietoisesti uudelleen? Se voi palauttaa aiemmin poissuljettuja tietoja. Paikallisen käsittelyn rajoitukset pysyvät voimassa.
Näytä 3 lähdettä lisää
Palauta aiemmat opastetut vastaukset
Ei käytetä puheluissa
Lataa alkuperäinen
Hallitse lähdettä`,
ar: `يمكنك كتابة ملاحظات قصيرة أو غير مكتملة أو بها أخطاء. أضف فقط ما يفيد هذه المحادثة.
مثال: مطوّر Shopify، خبرة 3 سنوات. يحتاج GreenLeaf إلى 3 صفحات. توافق Lena على النطاق. السعر غير مؤكد بعد…
تُستبعد المصادر المحلية قبل معالجة الذكاء الاصطناعي. يُعالج صوت المكالمة بشكل منفصل؛ وقد تُرسل المعلومة نفسها إذا نطقت بها في مكالمة تُنسخ سحابيًا.
الحفظ محلي ومجاني. التنظيم يستخدم رصيد الذكاء الاصطناعي، وبحد أقصى دفعتين للملفات الكبيرة. لا يبدأ إلا باختيارك. قد تستهلك الإجابة المفقودة رصيدًا أيضًا.
يمكنك استخدام المعلومات المحفوظة. التفاصيل الاختيارية يمكنها الانتظار.
حُفظت المسودة. أضف معلومات مفيدة عندما تكون مستعدًا.
محفوظ على هذا الجهاز
جارٍ الحفظ…
لم يُحفظ بعد
السؤال {count} من 3. يمكنك الإنهاء في أي وقت.
النص المنظّم بالذكاء الاصطناعي مسودة. راجع الأسماء والأسعار والتواريخ والمسؤوليات والمعلومات غير المؤكدة قبل استخدام ادعاءات المستندات.
تبني هذه المصادر سياق ملفك المحلي. المعلومات المستندة إلى مصدر ليست مؤكدة فرديًا. تُرسل المعلومات المناسبة والمسموح بها فقط مع طلبات الذكاء الاصطناعي.
المصادر والأصول
مستند إلى مصدر
نص المصدر
هل تريد حذف هذا المصدر ونسخه المحفوظة من الملف؟ تبقى المعلومات المحفوظة بشكل مستقل والتصديرات القديمة. لن يُستخدم هذا المصدر في السياق الجديد.
هل تريد استبعاد هذا المصدر والحقائق المشتقة منه من السياق المستقبلي؟ يبقى الأصل على الجهاز حتى إزالته. التصديرات القديمة وسجلات المكالمات السابقة منفصلة.
يتسع السياق الحالي لعدد {count} من المصادر.
اختر عنصرًا محفوظًا…
اختر مصدر عمل مستوردًا…
إضافة المصدر المحدد
مراجعة المعلومات المستعادة
المعلومات المستعادة غير مفعّلة. قد تحتوي هذه النسخة على معلومات أزلتها لاحقًا. استورد الاستبعادات الأحدث أولًا، أو فعّل هذه البيانات التاريخية باختيار صريح.
تصدير استبعادات الذاكرة
استيراد استبعادات الذاكرة
احتفظ بهذا الملف الخاص محدّثًا. يساعد في تطبيق اختيارات النسيان الأحدث عند استعادة نسخة قديمة بعد إعادة ضبط الجهاز.
إملاء ملاحظات أولية
تستخدم الميزة الصوتية رصيد النسخ. راجع النص قبل إضافته. لا يبدأ التسجيل مقابلة أسلوب التحدث.
إيقاف التسجيل
مراجعة النص المنسوخ
استخدام هذا النص
التخزين الدائم في المتصفح مفعّل. قد يؤدي مسح بيانات الموقع إلى حذف الذاكرة المحلية رغم ذلك. احتفظ بنسخة احتياطية.
التخزين الدائم في المتصفح غير مضمون. قد يؤدي مسح البيانات أو نقص المساحة إلى حذف الذاكرة المحلية. احتفظ بنسخة احتياطية.
محلي فقط
لا يوجد نص قابل للاستخدام بعد. أضف ملاحظة أو راجع النص المستخرج من المستند.
نسخ سابقة من المصدر
اقتراح حقائق دائمة من المكالمات لمراجعتي
تجربة مثال
ما زال الصوت والسياق المحدد يستخدمان المعالجة السحابية وسياسة احتفاظ المزوّد المعتادة. لن يحفظ هذا التطبيق نص المكالمة أو ملخصاتها أو تحديثات الذاكرة الخاصة بها. تبقى ذاكرة الملف المحفوظة سابقًا دون تغيير.
استخدام هذا المصدر مجددًا
هل تريد السماح بهذا المصدر مجددًا باختيار صريح؟ قد يعيد معلومات استبعدتها سابقًا. تبقى قيود المعالجة المحلية سارية.
عرض 3 مصادر أخرى
استعادة الإجابات الإرشادية السابقة
لا يُستخدم في المكالمات
تنزيل الأصل
إدارة هذا المصدر`,
he: `אפשר לכתוב הערות קצרות, שגיאות ומשפטים לא גמורים. הוסיפו רק מידע שמועיל לשיחה הזאת.
לדוגמה: מפתח Shopify, שלוש שנות ניסיון. GreenLeaf צריכים 3 עמודים. Lena מאשרת את ההיקף. המחיר עדיין לא אושר…
מקורות מקומיים מוחרגים לפני עיבוד ב-AI. אודיו של שיחות מעובד בנפרד; אמירת אותו מידע בשיחה שמתומללת בענן עדיין עשויה לשלוח אותו.
שמירה מקומית היא ללא עלות. הארגון משתמש בקרדיטים של AI, עד 2 אצוות לפרופילים גדולים. הוא מתחיל רק מבחירה שלכם. גם תשובה שאבדה עשויה לצרוך קרדיטים.
אפשר להשתמש במידע שנשמר. פרטים שאינם חובה יכולים לחכות.
הטיוטה נשמרה. הוסיפו מידע מועיל כשתהיו מוכנים.
נשמר במכשיר הזה
שומר…
טרם נשמר
שאלה {count} מתוך 3. אפשר לסיים בכל עת.
טקסט שאורגן ב-AI הוא טיוטה. בדקו שמות, מחירים, תאריכים, אחריות ואי-ודאות לפני שימוש בטענות ממסמכים.
המקורות בונים את ההקשר המקומי של הפרופיל. מידע מבוסס מקור אינו מאושר בנפרד. רק מידע רלוונטי ומותר נשלח בבקשות AI.
מקורות וקבצים מקוריים
מבוסס מקור
טקסט המקור
למחוק את המקור ואת גרסאותיו השמורות מהפרופיל? מידע שנשמר בנפרד וייצואים ישנים יישארו. המקור לא ישמש עוד בהקשר חדש.
להחריג את המקור ואת העובדות הנגזרות ממנו מהקשר עתידי? המקור יישאר במכשיר עד שיוסר. ייצואים ישנים ורשומות שיחה קודמות נפרדים.
בהקשר הנוכחי יש מקום ל-{count} מקורות.
בחרו פריט שמור…
בחרו מקור עבודה שיובא…
הוספת המקור שנבחר
בדיקת מידע ששוחזר
המידע ששוחזר אינו פעיל. העותק עשוי להכיל מידע שהוסר לאחר יצירתו. ייבאו קודם החרגות חדשות יותר או הפעילו את השחזור ההיסטורי במפורש.
ייצוא החרגות זיכרון
ייבוא החרגות זיכרון
שמרו על עדכניות הקובץ הפרטי הזה. הוא מסייע להחיל בחירות שכחה חדשות כשמשחזרים גיבוי ישן לאחר איפוס המכשיר.
הכתבת הערות ראשוניות
קול משתמש בקרדיטים לתמלול. בדקו את הטקסט לפני הוספתו. ההקלטה אינה מתחילה ריאיון סגנון דיבור.
עצירת ההקלטה
בדיקת התמלול
שימוש בתמלול הזה
אחסון מתמשך בדפדפן פעיל. ניקוי נתוני האתר עדיין יכול להסיר זיכרון מקומי. שמרו גיבוי.
אחסון מתמשך בדפדפן אינו מובטח. ניקוי נתונים או מחסור במקום יכולים להסיר זיכרון מקומי. שמרו גיבוי.
מקומי בלבד
עדיין אין טקסט לשימוש. הוסיפו הערה או בדקו טקסט שחולץ ממסמך.
גרסאות קודמות של המקור
הצעת עובדות מתמשכות משיחות לבדיקה שלי
ניסיון עם דוגמה
האודיו וההקשר שנבחר עדיין משתמשים בעיבוד ענן ובשמירת הנתונים הרגילה של הספק. האפליקציה אינה שומרת תמלול, סיכומים או עדכוני זיכרון של השיחה הזאת. זיכרון הפרופיל שכבר נשמר אינו משתנה.
שימוש חוזר במקור הזה
לאפשר את המקור שוב במפורש? הדבר עשוי להחזיר מידע שהוחרג קודם. הגבלות העיבוד המקומי נשארות בתוקף.
הצגת עוד 3 מקורות
שחזור תשובות קודמות מההדרכה
אינו משמש בשיחות
הורדת המקור
ניהול המקור הזה`,
};

export const intakeDetails: Record<string, Messages> = Object.fromEntries(Object.entries(text).map(([locale, block]) => {
  const lines = block.split('\n');
  if (lines.length !== keys.length) throw Error(`Incomplete intake copy: ${locale}`);
  return [locale, Object.fromEntries(keys.map((key, index) => [`intake.${key}`, lines[index]]))];
}));
