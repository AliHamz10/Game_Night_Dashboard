import json, sys
from reportlab.lib.pagesizes import A4
from reportlab.lib import colors
from reportlab.lib.units import mm
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.enums import TA_LEFT
from reportlab.platypus import (SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle,
                                PageBreak, KeepTogether, Flowable)

src, out = sys.argv[1], sys.argv[2]
d = json.load(open(src, encoding='utf-8'))

INK = colors.HexColor('#1e2933'); SLATE = colors.HexColor('#4c5b69')
MIST = colors.HexColor('#f4f6f8'); LINE = colors.HexColor('#e2e8ed')
BLUE = colors.HexColor('#185aa2'); YELLOW = colors.HexColor('#e6b400')

W, H = A4
M = 16*mm
CW = W - 2*M

st = {
 'h1c': ParagraphStyle('h1c', fontName='Helvetica-Bold', fontSize=15, leading=18, textColor=INK, spaceAfter=2),
 'h1': ParagraphStyle('h1', fontName='Helvetica-Bold', fontSize=22, leading=26, textColor=INK, spaceAfter=4),
 'sub': ParagraphStyle('sub', fontName='Helvetica', fontSize=10.5, leading=14, textColor=SLATE),
 'h2': ParagraphStyle('h2', fontName='Helvetica-Bold', fontSize=13, leading=16, textColor=colors.white),
 'note': ParagraphStyle('note', fontName='Helvetica-Oblique', fontSize=9, leading=12, textColor=SLATE),
 'q': ParagraphStyle('q', fontName='Helvetica-Bold', fontSize=10, leading=13, textColor=INK),
 'opt': ParagraphStyle('opt', fontName='Helvetica', fontSize=9.5, leading=12, textColor=INK),
 'tiny': ParagraphStyle('tiny', fontName='Helvetica', fontSize=7.5, leading=9, textColor=SLATE),
 'cell': ParagraphStyle('cell', fontName='Helvetica', fontSize=8.5, leading=10.5, textColor=INK),
 'cellb': ParagraphStyle('cellb', fontName='Helvetica-Bold', fontSize=9, leading=11, textColor=INK),
}

BOX = 9

def box_cell():
    t = Table([['']], colWidths=[BOX], rowHeights=[BOX])
    t.setStyle(TableStyle([('BOX', (0,0), (-1,-1), 0.8, INK)]))
    return t

def options_row(options, inline=True):
    """Checkbox + label pairs, wrapped into rows."""
    cells = []
    for o in options:
        cells.append([box_cell(), Paragraph(o, st['opt'])])
    per_row = 4 if inline else 2
    # estimate: use fixed column widths
    rows = [cells[i:i+per_row] for i in range(0, len(cells), per_row)]
    data = []
    for r in rows:
        flat = []
        for c in r:
            flat += c
        while len(flat) < per_row*2:
            flat += ['', '']
        data.append(flat)
    label_w = (CW - per_row*(BOX+4)) / per_row
    cw = []
    for _ in range(per_row):
        cw += [BOX+4, label_w]
    t = Table(data, colWidths=cw)
    t.setStyle(TableStyle([('VALIGN',(0,0),(-1,-1),'TOP'),('LEFTPADDING',(0,0),(-1,-1),0),
                           ('RIGHTPADDING',(0,0),(-1,-1),2),('TOPPADDING',(0,0),(-1,-1),1),('BOTTOMPADDING',(0,0),(-1,-1),3)]))
    return t

def scale_row(labels, low=None, high=None, numbers=None):
    n = len(labels)
    boxes = []
    for i, lab in enumerate(labels):
        num = numbers[i] if numbers else str(i+1)
        boxes.append([box_cell(), Paragraph(num, st['cellb'])])
    data = [[x for b in boxes for x in b]]
    cw = []
    for _ in range(n):
        cw += [BOX+4, 20]
    t = Table(data, colWidths=cw, hAlign='LEFT')
    t.setStyle(TableStyle([('VALIGN',(0,0),(-1,-1),'MIDDLE'),('LEFTPADDING',(0,0),(-1,-1),0),('RIGHTPADDING',(0,0),(-1,-1),0),
                           ('TOPPADDING',(0,0),(-1,-1),1),('BOTTOMPADDING',(0,0),(-1,-1),1)]))
    if low or high:
        lab = Table([[Paragraph(low or '', st['tiny']), t, Paragraph(high or '', st['tiny'])]],
                    colWidths=[70, sum(cw)+6, 70], hAlign='LEFT')
        lab.setStyle(TableStyle([('VALIGN',(0,0),(-1,-1),'MIDDLE'),('LEFTPADDING',(0,0),(-1,-1),0),('RIGHTPADDING',(0,0),(-1,-1),4),
                                 ('TOPPADDING',(0,0),(-1,-1),0),('BOTTOMPADDING',(0,0),(-1,-1),2)]))
        return lab
    return t

def likert_row(scale):
    data = [[x for lab in scale for x in [box_cell(), Paragraph(lab, st['tiny'])]]]
    cw = []
    for _ in scale:
        cw += [BOX+4, (CW/len(scale)) - (BOX+4)]
    t = Table(data, colWidths=cw)
    t.setStyle(TableStyle([('VALIGN',(0,0),(-1,-1),'MIDDLE'),('LEFTPADDING',(0,0),(-1,-1),0),('RIGHTPADDING',(0,0),(-1,-1),2),
                           ('TOPPADDING',(0,0),(-1,-1),1),('BOTTOMPADDING',(0,0),(-1,-1),2)]))
    return t

def text_lines(n):
    data = [[''] for _ in range(n)]
    t = Table(data, colWidths=[CW], rowHeights=[14]*n)
    t.setStyle(TableStyle([('LINEBELOW',(0,0),(-1,-1),0.5,LINE)]))
    return t

def question(q, num, scale5):
    parts = [Paragraph(f'<font color="#185aa2">{num}.</font>&nbsp; {q["label"]}', st['q']), Spacer(1, 2)]
    t = q['type']
    if t == 'text':
        parts.append(text_lines(1 if q.get('short') else 2))
    elif t == 'single':
        parts.append(options_row(q['options'], inline=q.get('inline', False) or all(len(o) < 14 for o in q['options'])))
    elif t == 'rating':
        parts.append(scale_row(['']*5, q.get('low'), q.get('high')))
    elif t == 'nps':
        parts.append(scale_row(['']*11, None, None, numbers=[str(i) for i in range(11)]))
    elif t == 'likert':
        parts.append(likert_row(scale5))
    parts.append(Spacer(1, 5))
    return KeepTogether(parts)

def section_header(title, note=None):
    t = Table([[Paragraph(title, st['h2'])]], colWidths=[CW])
    t.setStyle(TableStyle([('BACKGROUND',(0,0),(-1,-1),BLUE),('LEFTPADDING',(0,0),(-1,-1),8),
                           ('TOPPADDING',(0,0),(-1,-1),5),('BOTTOMPADDING',(0,0),(-1,-1),5)]))
    out = [Spacer(1, 6), t]
    if note:
        out += [Spacer(1, 3), Paragraph(note, st['note'])]
    out.append(Spacer(1, 5))
    return out

def footer(canvas, doc):
    canvas.saveState()
    canvas.setStrokeColor(YELLOW); canvas.setLineWidth(3)
    canvas.line(M, 10*mm, M + CW/3, 10*mm)
    canvas.setStrokeColor(BLUE); canvas.line(M + CW/3, 10*mm, M + 2*CW/3, 10*mm)
    canvas.setStrokeColor(INK); canvas.line(M + 2*CW/3, 10*mm, M + CW, 10*mm)
    canvas.setFont('Helvetica', 8); canvas.setFillColor(SLATE)
    canvas.drawString(M, 6*mm, 'Game Night feedback')
    canvas.drawRightString(W - M, 6*mm, f'Page {doc.page}')
    canvas.restoreState()

story = []

# ---------- Page 1: match check-in cards (two per sheet) ----------
def check_in_card(story):
    qk = d['quick']
    story.append(Paragraph('Match check-in card', st['h1c']))
    story.append(Paragraph('For the organiser. Fill one card per match while you enter the scores. '
                           'Ask each real player the questions below; leave bot seats blank.', st['sub']))
    story.append(Spacer(1, 5))
    meta = Table([[Paragraph('<b>Game</b>', st['cell']), '', Paragraph('<b>Version</b>', st['cell']),
                   Table([[box_cell(), Paragraph('Physical', st['opt']), box_cell(), Paragraph('Digital', st['opt'])]],
                         colWidths=[BOX+4, 50, BOX+4, 50], style=[('LEFTPADDING',(0,0),(-1,-1),0),('VALIGN',(0,0),(-1,-1),'MIDDLE')]),
                   Paragraph('<b>Time</b>', st['cell']), '']],
                 colWidths=[36, 150, 44, 130, 32, CW-392])
    meta.setStyle(TableStyle([('LINEBELOW',(1,0),(1,0),0.6,INK),('LINEBELOW',(5,0),(5,0),0.6,INK),('VALIGN',(0,0),(-1,-1),'MIDDLE'),
                              ('LEFTPADDING',(0,0),(-1,-1),2)]))
    story.append(meta)
    story.append(Spacer(1, 10))

    head = [Paragraph('', st['cell'])] + [Paragraph(f'<b>Seat {i}</b><br/><font size="7" color="#4c5b69">name: ____________</font>', st['cell']) for i in range(1,5)]
    rows = [head]
    for q in qk['questions']:
        if q['type'] == 'rating':
            hint = '1 2 3 4 5'
        elif q['type'] == 'single':
            hint = ' / '.join(o.split(' (')[0].replace('A confusing rule','Rule').replace('Bug or glitch','Bug').replace('Fiddly to track','Fiddly').replace('Something else','Other') for o in q['options'])
        else:
            hint = ''
        label = Paragraph(f'<b>{q["label"]}</b><br/><font size="7.5" color="#4c5b69">{hint}</font>', st['cell'])
        rows.append([label, '', '', '', ''])
    colw = [CW*0.36] + [CW*0.16]*4
    heights = [None] + [38 if q['type']=='text' else 33 for q in qk['questions']]
    t = Table(rows, colWidths=colw, rowHeights=heights, repeatRows=1)
    t.setStyle(TableStyle([('GRID',(0,0),(-1,-1),0.5,LINE),('BACKGROUND',(0,0),(-1,0),MIST),('BACKGROUND',(0,1),(0,-1),MIST),
                           ('VALIGN',(0,0),(-1,-1),'TOP'),('LEFTPADDING',(0,0),(-1,-1),5),('TOPPADDING',(0,0),(-1,-1),4)]))
    story.append(t)
    story.append(Spacer(1, 10))
    story.append(Paragraph('Tip: read the scale out loud once ("one is not fun, five is great") and then just ask the number. '
                           'Write the first answer they give; do not negotiate it. The "one thing you would change" line is the most valuable box on this card.', st['note']))

check_in_card(story)
story.append(Spacer(1, 14))
cut = Table([['']], colWidths=[CW], rowHeights=[1]); cut.setStyle(TableStyle([('LINEABOVE',(0,0),(-1,-1),0.6,SLATE,None,(3,3))]))
story.append(cut)
story.append(Spacer(1, 10))
check_in_card(story)
story.append(PageBreak())

# ---------- Full questionnaire ----------
story.append(Paragraph(d['title'], st['h1']))
story.append(Paragraph(d['intro'], st['sub']))
n = 0
for s in d['sections']:
    story += section_header(s['title'], s.get('note'))
    for q in s['questions']:
        n += 1
        story.append(question(q, n, d['scale5']))
story.append(Spacer(1, 10))
story.append(Paragraph('Thank you. Hand this back to an organiser, or fill it in on your phone at the leaderboard site under Feedback.', st['sub']))

doc = SimpleDocTemplate(out, pagesize=A4, leftMargin=M, rightMargin=M, topMargin=14*mm, bottomMargin=16*mm,
                        title='Game Night feedback questionnaire', author='Game Night')
doc.build(story, onFirstPage=footer, onLaterPages=footer)
print('wrote', out)
