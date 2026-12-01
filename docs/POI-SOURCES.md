# Gardani places

Origin is the Gardani point in `src/project.config.js`: `41.7864064, 44.8206962` (Aleksi Gobronidze St 6). The same point is the `origin` in `public/data/context.json`.

Every row below was read from OpenStreetMap on 1 Dec 2026. The biograpi.ge Gardani page does not publish a place list in its HTML, so it was not used as a source. Nothing without an OSM object is shown.

## Position

Local metres, matching the 3D scene (`x` east, `z` south):

- `x = (lng − 44.8206962) × 111320 × cos(41.7864064°)`
- `z = (41.7864064 − lat) × 110540`
- straight-line metres = `hypot(x, z)`, rounded

## Time

The public OSRM foot service (`router.project-osrm.org/route/v1/foot`) was tried and rejected. For Akhmeteli Theatre it returned a 3.2 km path in 293 seconds (about 39 km/h), and the bus stop 24 m away was routed as 1.1 km. Those are not walking times.

Minutes on the site are `max(1, round(straight-line metres × 1.3 / 80))`: the straight line, plus 30 percent for the street, at 80 metres a minute. The card marks that estimate as approximate (`src` is not `client`).

## Places

| id | OSM | Coordinates | Straight line | Minutes | Names used |
| --- | --- | --- | --- | --- | --- |
| bus | [node/9709633800](https://www.openstreetmap.org/node/9709633800) | 41.7865052, 44.8204343 | 24 m | 1 | `name`, `name:en`. No `name:ru`, so Russian keeps the Georgian `name`. `highway=bus_stop`. |
| kinder | [node/9774474651](https://www.openstreetmap.org/node/9774474651) | 41.7871793, 44.8204928 | 87 m | 1 | `name` only (`ბაგა ბაღი "ია"`). English and Russian use that same string. `amenity=kindergarten`. |
| dada | [node/9779353685](https://www.openstreetmap.org/node/9779353685) | 41.7875225, 44.8199369 | 139 m | 2 | `name` / `name:ka` დადა, `name:en` Dada. No `name:ru`, so Russian uses Dada. `amenity=clinic`. |
| fresco | [way/223802508](https://www.openstreetmap.org/way/223802508) | 41.7882514, 44.8192224 (way centre) | 238 m | 4 | `name:ka` ფრესკო, `name:en` Fresco, `name:ru` Фреско. `shop=supermarket`. |
| liberty | [node/9794608324](https://www.openstreetmap.org/node/9794608324) | 41.7842627, 44.8252840 | 449 m | 7 | `name:ka` ლიბერთი, `name:en` Liberty, `name:ru` Либерти. `amenity=bank`. |
| school | [way/744599741](https://www.openstreetmap.org/way/744599741) | 41.7911309, 44.8236270 (way centre) | 576 m | 9 | `name:ka` №79 საჯარო სკოლა, `name:en` Public School #79, `name:ru` Публичная школа №79. `amenity=school`. |
| metro | [node/437955651](https://www.openstreetmap.org/node/437955651) | 41.7913808, 44.8146252 | 746 m | 12 | `name:ka` ახმეტელის თეატრი, `name:en` Akhmeteli Theatre, `name:ru` Ахметелис театри. `station=subway`, network თბილისის მეტროპოლიტენი. Wikidata [Q2469715](https://www.wikidata.org/wiki/Q2469715). |

The words “მეტროსადგური / metro station / станция метро” and “ავტობუსის გაჩერება / bus stop / остановка” are the OSM `station=subway` and `highway=bus_stop` tags, not extra places. Short map labels are shortened forms of those same names.

Hisni’s Isani metro, School No. 87, the Isani bus stop, Evex, Aversi, Bank of Georgia, Carrefour, and Kindergarten No. 30 are removed. They are not these objects.
